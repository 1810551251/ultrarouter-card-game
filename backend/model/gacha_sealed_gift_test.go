package model_test

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/ed25519"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/model"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func sealedGiftFixture(t *testing.T, userID int, now time.Time, amount int, expires time.Time) string {
	t.Helper()
	key, binding, identity, nonce := make([]byte, 32), make([]byte, 32), make([]byte, 16), make([]byte, 12)
	for _, buffer := range [][]byte{key, binding, identity, nonce} {
		_, err := rand.Read(buffer)
		require.NoError(t, err)
	}
	public, private, err := ed25519.GenerateKey(rand.Reader)
	require.NoError(t, err)
	encode := base64.RawURLEncoding.EncodeToString
	keyID := encode(identity)
	mac := hmac.New(sha256.New, binding)
	mac.Write([]byte(fmt.Sprintf("gacha-redeem-account/v1:%d", userID)))
	config := map[string]any{
		"version": 2, "key_id": keyID, "key": encode(key), "verify_key": encode(public),
		"binding_key": encode(binding), "subject": encode(mac.Sum(nil)),
		"resources": map[string]int{"token": amount}, "not_after": now.Add(time.Hour).Unix(),
	}
	raw, err := json.Marshal(config)
	require.NoError(t, err)
	path := filepath.Join(t.TempDir(), "synthetic-gift.json")
	require.NoError(t, os.WriteFile(path, raw, 0600))
	t.Setenv("GACHA_REDEEM_CONFIG", path)
	plain, err := json.Marshal(map[string]any{
		"v": 2, "resources": map[string]int{"token": amount}, "expires_at": expires.Unix(),
	})
	require.NoError(t, err)
	block, err := aes.NewCipher(key)
	require.NoError(t, err)
	aead, err := cipher.NewGCM(block)
	require.NoError(t, err)
	sealed := aead.Seal(append([]byte{}, nonce...), nonce, plain, []byte("gacha-redeem/v2:"+keyID))
	message := "SG2." + keyID + "." + encode(sealed)
	return message + "." + encode(ed25519.Sign(private, []byte("gacha-redeem-sign/v2:"+message)))
}

func sealedGiftIntent(code string) model.GachaActionIntent {
	return model.GachaActionIntent{Action: "redeem_code", ItemID: &code, RequestID: uuid.NewString()}
}

func testGachaSealedGiftDatabase(t *testing.T, now time.Time) {
	t.Run("unconfigured_fails_closed_without_changing_assets", func(t *testing.T) {
		owner := gachaUser(t)
		before := gachaState(t, owner.Id, now)
		code := sealedGiftFixture(t, owner.Id, now, 7, now.Add(time.Hour))
		t.Setenv("GACHA_REDEEM_CONFIG", "")
		_, err := model.ApplyGachaAction(owner.Id, sealedGiftIntent(code), now)
		require.ErrorIs(t, err, model.ErrGachaRedeemCode)
		require.Equal(t, before.Token, gachaState(t, owner.Id, now).Token)
	})
	t.Run("receipt_replay_survives_new_request_rejection_and_mail_cleanup", func(t *testing.T) {
		owner := gachaUser(t)
		before := gachaState(t, owner.Id, now)
		code := sealedGiftFixture(t, owner.Id, now, 7, now.Add(time.Hour))
		intent := sealedGiftIntent(code)
		paid, err := model.ApplyGachaAction(owner.Id, intent, now)
		require.NoError(t, err)
		require.Equal(t, before.Token+7, paid.Save.Token)
		replay, err := model.ApplyGachaAction(owner.Id, intent, now.Add(time.Second))
		require.NoError(t, err)
		assertGachaWireEqual(t, paid, replay)
		_, err = model.ApplyGachaAction(owner.Id, sealedGiftIntent(code), now.Add(2*time.Second))
		require.ErrorIs(t, err, model.ErrGachaRedeemCode)
		state := gachaState(t, owner.Id, now)
		for _, mail := range state.Mailbox.Messages {
			mail.Read, mail.Claimed = true, true
		}
		seedGachaState(t, owner.Id, state)
		_, err = model.ApplyGachaAction(owner.Id, model.GachaActionIntent{
			Action: "mail_delete_read", RequestID: uuid.NewString(),
		}, now)
		require.NoError(t, err)
		_, err = model.ApplyGachaAction(owner.Id, sealedGiftIntent(code), now)
		require.ErrorIs(t, err, model.ErrGachaRedeemCode)
		require.Equal(t, before.Token+7, gachaState(t, owner.Id, now).Token)
		var user model.User
		require.NoError(t, model.DB.First(&user, owner.Id).Error)
		require.Equal(t, owner.Quota, user.Quota)
	})
	t.Run("concurrent_fresh_requests_grant_exactly_once", func(t *testing.T) {
		owner := gachaUser(t)
		before := gachaState(t, owner.Id, now)
		code := sealedGiftFixture(t, owner.Id, now, 11, now.Add(time.Hour))
		start := make(chan struct{})
		results := make(chan error, 6)
		var workers sync.WaitGroup
		for range 6 {
			workers.Add(1)
			go func() {
				defer workers.Done()
				<-start
				_, err := model.ApplyGachaAction(owner.Id, sealedGiftIntent(code), now)
				results <- err
			}()
		}
		close(start)
		workers.Wait()
		close(results)
		successes := 0
		for err := range results {
			if err == nil {
				successes++
			} else {
				require.ErrorIs(t, err, model.ErrGachaRedeemCode)
			}
		}
		require.Equal(t, 1, successes)
		require.Equal(t, before.Token+11, gachaState(t, owner.Id, now).Token)
	})
	t.Run("capacity_failure_does_not_consume_code_or_request_receipt", func(t *testing.T) {
		owner := gachaUser(t)
		state := gachaState(t, owner.Id, now)
		state.Token = 1_000_000_000
		seedGachaState(t, owner.Id, state)
		code := sealedGiftFixture(t, owner.Id, now, 13, now.Add(time.Hour))
		intent := sealedGiftIntent(code)
		_, err := model.ApplyGachaAction(owner.Id, intent, now)
		require.ErrorIs(t, err, model.ErrGachaCapacity)
		state = gachaState(t, owner.Id, now)
		require.Equal(t, 1_000_000_000, state.Token)
		state.Token -= 13
		seedGachaState(t, owner.Id, state)
		paid, err := model.ApplyGachaAction(owner.Id, intent, now)
		require.NoError(t, err)
		require.Equal(t, 1_000_000_000, paid.Save.Token)
	})
	t.Run("wrong_account_tampering_and_expiry_cannot_grant", func(t *testing.T) {
		owner, other := gachaUser(t), gachaUser(t)
		before := gachaState(t, owner.Id, now)
		code := sealedGiftFixture(t, owner.Id, now, 17, now.Add(time.Hour))
		_, err := model.ApplyGachaAction(other.Id, sealedGiftIntent(code), now)
		require.ErrorIs(t, err, model.ErrGachaRedeemCode)
		pieces := strings.Split(code, ".")
		signature, err := base64.RawURLEncoding.DecodeString(pieces[3])
		require.NoError(t, err)
		signature[0] ^= 1
		pieces[3] = base64.RawURLEncoding.EncodeToString(signature)
		_, err = model.ApplyGachaAction(owner.Id, sealedGiftIntent(strings.Join(pieces, ".")), now)
		require.ErrorIs(t, err, model.ErrGachaRedeemCode)
		expired := sealedGiftFixture(t, owner.Id, now, 17, now.Add(-time.Second))
		_, err = model.ApplyGachaAction(owner.Id, sealedGiftIntent(expired), now)
		require.ErrorIs(t, err, model.ErrGachaRedeemCode)
		require.Equal(t, before.Token, gachaState(t, owner.Id, now).Token)
	})
}
