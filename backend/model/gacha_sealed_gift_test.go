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
		owner := gachaVeteran(t, now)
		before := gachaState(t, owner.Id, now)
		code := sealedGiftFixture(t, owner.Id, now, 7, now.Add(time.Hour))
		t.Setenv("GACHA_REDEEM_CONFIG", "")
		_, err := model.ApplyGachaAction(owner.Id, sealedGiftIntent(code), now)
		require.ErrorIs(t, err, model.ErrGachaRedeemCode)
		require.Equal(t, before.Token, gachaState(t, owner.Id, now).Token)
	})
	t.Run("receipt_replay_survives_new_request_rejection_and_mail_cleanup", func(t *testing.T) {
		owner := gachaVeteran(t, now)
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
		owner := gachaVeteran(t, now)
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
		owner := gachaVeteran(t, now)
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
		owner, other := gachaVeteran(t, now), gachaVeteran(t, now)
		before := gachaState(t, owner.Id, now)
		code := sealedGiftFixture(t, owner.Id, now, 17, now.Add(time.Hour))
		_, err := model.ApplyGachaAction(other.Id, sealedGiftIntent(code), now)
		require.ErrorIs(t, err, model.ErrGachaRedeemCode)
		pieces := strings.Split(code, ".")
		noncanonical := append([]string{}, pieces...)
		noncanonical[3] = pieces[3][:10] + "\n" + pieces[3][10:]
		_, err = model.ApplyGachaAction(owner.Id, sealedGiftIntent(strings.Join(noncanonical, ".")), now)
		require.ErrorIs(t, err, model.ErrGachaRedeemCode, "alternate encodings must not bypass the consumption marker")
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

func signedGiftDatabaseSigner(t *testing.T) func(int, string, map[string]int, time.Time) string {
	t.Helper()
	public, private, err := ed25519.GenerateKey(rand.Reader)
	require.NoError(t, err)
	identity := make([]byte, 16)
	_, err = rand.Read(identity)
	require.NoError(t, err)
	encode := base64.RawURLEncoding.EncodeToString
	keyID := encode(identity)
	config, err := json.Marshal(map[string]any{"version": 3, "keys": map[string]string{keyID: encode(public)}})
	require.NoError(t, err)
	path := filepath.Join(t.TempDir(), "public-keys.json")
	require.NoError(t, os.WriteFile(path, config, 0600))
	t.Setenv("GACHA_REDEEM_PUBLIC_KEYS", path)
	return func(userID int, giftID string, resources map[string]int, expires time.Time) string {
		t.Helper()
		expiry := int64(0)
		if !expires.IsZero() {
			expiry = expires.Unix()
		}
		plain, err := json.Marshal(map[string]any{
			"v": 3, "gift_id": giftID, "user_id": userID, "resources": resources, "expires_at": expiry,
		})
		require.NoError(t, err)
		message := "SG3." + keyID + "." + encode(plain)
		return message + "." + encode(ed25519.Sign(private, []byte("gacha-redeem-sign/v3:"+message)))
	}
}

func testGachaSignedGiftDatabase(t *testing.T, now time.Time) {
	t.Run("host_trust_account_signature_and_expiry_fail_closed", func(t *testing.T) {
		owner, other := gachaVeteran(t, now), gachaVeteran(t, now)
		before := gachaState(t, owner.Id, now)
		otherBefore := gachaState(t, other.Id, now)
		sign := signedGiftDatabaseSigner(t)
		code := sign(owner.Id, "trust-boundary", map[string]int{"token": 7}, now.Add(time.Hour))
		config := os.Getenv("GACHA_REDEEM_PUBLIC_KEYS")
		t.Setenv("GACHA_REDEEM_PUBLIC_KEYS", "")
		_, err := model.ApplyGachaAction(owner.Id, sealedGiftIntent(code), now)
		require.ErrorIs(t, err, model.ErrGachaRedeemCode)
		t.Setenv("GACHA_REDEEM_PUBLIC_KEYS", config)
		_, err = model.ApplyGachaAction(other.Id, sealedGiftIntent(code), now)
		require.ErrorIs(t, err, model.ErrGachaRedeemCode)
		pieces := strings.Split(code, ".")
		pieces[3] = pieces[3][:10] + "\n" + pieces[3][10:]
		_, err = model.ApplyGachaAction(owner.Id, sealedGiftIntent(strings.Join(pieces, ".")), now)
		require.ErrorIs(t, err, model.ErrGachaRedeemCode)
		for _, expiry := range []time.Time{now, now.Add(-time.Second)} {
			bad := sign(owner.Id, "expired", map[string]int{"token": 7}, expiry)
			_, err = model.ApplyGachaAction(owner.Id, sealedGiftIntent(bad), now)
			require.ErrorIs(t, err, model.ErrGachaRedeemCode)
		}
		require.Equal(t, before.Token, gachaState(t, owner.Id, now).Token)
		require.Equal(t, otherBefore.Token, gachaState(t, other.Id, now).Token)
	})
	t.Run("receipt_cleanup_and_key_rotation_preserve_single_use", func(t *testing.T) {
		owner := gachaVeteran(t, now)
		before := gachaState(t, owner.Id, now)
		sign := signedGiftDatabaseSigner(t)
		code := sign(owner.Id, "stable-identity", map[string]int{"token": 11}, now.Add(time.Hour))
		intent := sealedGiftIntent(code)
		paid, err := model.ApplyGachaAction(owner.Id, intent, now)
		require.NoError(t, err)
		require.Equal(t, before.Token+11, paid.Save.Token)
		replay, err := model.ApplyGachaAction(owner.Id, intent, now.Add(time.Second))
		require.NoError(t, err)
		assertGachaWireEqual(t, paid, replay)
		_, err = model.ApplyGachaAction(owner.Id, sealedGiftIntent(code), now)
		require.ErrorIs(t, err, model.ErrGachaRedeemCode)
		_, err = model.ApplyGachaAction(owner.Id, model.GachaActionIntent{Action: "mail_delete_read", RequestID: uuid.NewString()}, now)
		require.NoError(t, err)
		rotated := signedGiftDatabaseSigner(t)
		changedCode := rotated(owner.Id, "stable-identity", map[string]int{"token": 17}, now.Add(2*time.Hour))
		require.NotEqual(t, code, changedCode)
		_, err = model.ApplyGachaAction(owner.Id, sealedGiftIntent(changedCode), now)
		require.ErrorIs(t, err, model.ErrGachaRedeemCode)
		replay, err = model.ApplyGachaAction(owner.Id, intent, now.Add(time.Second))
		require.NoError(t, err, "a committed receipt remains replayable after verification-key rotation")
		assertGachaWireEqual(t, paid, replay)
		require.Equal(t, before.Token+11, gachaState(t, owner.Id, now).Token)
		var user model.User
		require.NoError(t, model.DB.First(&user, owner.Id).Error)
		require.Equal(t, owner.Quota, user.Quota)
	})
	t.Run("concurrent_fresh_requests_grant_once", func(t *testing.T) {
		owner := gachaVeteran(t, now)
		before := gachaState(t, owner.Id, now)
		code := signedGiftDatabaseSigner(t)(owner.Id, "concurrent", map[string]int{"token": 13}, now.Add(time.Hour))
		start, results := make(chan struct{}), make(chan error, 6)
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
		require.Equal(t, before.Token+13, gachaState(t, owner.Id, now).Token)
	})
	t.Run("capacity_failure_preserves_gift_and_request_for_retry", func(t *testing.T) {
		owner := gachaVeteran(t, now)
		state := gachaState(t, owner.Id, now)
		state.Token = 1_000_000_000
		seedGachaState(t, owner.Id, state)
		code := signedGiftDatabaseSigner(t)(owner.Id, "capacity", map[string]int{"token": 17, "gold": 5}, now.Add(time.Hour))
		intent := sealedGiftIntent(code)
		_, err := model.ApplyGachaAction(owner.Id, intent, now)
		require.ErrorIs(t, err, model.ErrGachaCapacity)
		unpaid := gachaState(t, owner.Id, now)
		require.Equal(t, state.Token, unpaid.Token)
		require.Equal(t, state.Gold, unpaid.Gold)
		require.False(t, unpaid.Mailbox.Redeemed["signed:v3:capacity"])
		unpaid.Token -= 17
		seedGachaState(t, owner.Id, unpaid)
		paid, err := model.ApplyGachaAction(owner.Id, intent, now)
		require.NoError(t, err)
		require.Equal(t, 1_000_000_000, paid.Save.Token)
		require.Equal(t, state.Gold+5*testGoldUnit, paid.Save.Gold)
	})
}
