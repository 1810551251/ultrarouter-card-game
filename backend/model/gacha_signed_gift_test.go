package model

import (
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func signedGiftUnitSigner(t *testing.T) func(gachaSignedGiftPayload) string {
	t.Helper()
	public, private, err := ed25519.GenerateKey(rand.Reader)
	require.NoError(t, err)
	const keyID = "synthetic-review-key"
	encode := base64.RawURLEncoding.EncodeToString
	config, err := json.Marshal(gachaSignedGiftConfig{Version: 3, Keys: map[string]string{keyID: encode(public)}})
	require.NoError(t, err)
	path := filepath.Join(t.TempDir(), "public-keys.json")
	require.NoError(t, os.WriteFile(path, config, 0600))
	t.Setenv("GACHA_REDEEM_PUBLIC_KEYS", path)
	return func(payload gachaSignedGiftPayload) string {
		t.Helper()
		plain, err := json.Marshal(payload)
		require.NoError(t, err)
		message := "SG3." + keyID + "." + encode(plain)
		return message + "." + encode(ed25519.Sign(private, []byte("gacha-redeem-sign/v3:"+message)))
	}
}

func TestGachaSignedGiftRequiresHostTrust(t *testing.T) {
	now := time.Date(2026, 12, 9, 12, 0, 0, 0, gameZone)
	sign := signedGiftUnitSigner(t)
	code := sign(gachaSignedGiftPayload{Version: 3, GiftID: "trust-test", UserID: 7, Resources: map[string]int{"token": 3}})
	_, err := decodeGachaSignedGift(7, code, now)
	require.NoError(t, err)
	for name, data := range map[string]string{
		"unconfigured":  "",
		"malformed":     "{",
		"wrong-version": `{"version":2,"keys":{"synthetic-review-key":"invalid"}}`,
		"empty":         `{"version":3,"keys":{}}`,
		"unknown-key":   `{"version":3,"keys":{"other":"invalid"}}`,
		"invalid-key":   `{"version":3,"keys":{"synthetic-review-key":"invalid"}}`,
		"oversized":     strings.Repeat(" ", 131073),
	} {
		t.Run(name, func(t *testing.T) {
			path := ""
			if data != "" {
				path = filepath.Join(t.TempDir(), "public-keys.json")
				require.NoError(t, os.WriteFile(path, []byte(data), 0600))
			}
			t.Setenv("GACHA_REDEEM_PUBLIC_KEYS", path)
			_, err := decodeGachaSignedGift(7, code, now)
			require.ErrorIs(t, err, ErrGachaRedeemCode)
		})
	}
	t.Setenv("GACHA_REDEEM_PUBLIC_KEYS", filepath.Join(t.TempDir(), "missing.json"))
	_, err = decodeGachaSignedGift(7, code, now)
	require.ErrorIs(t, err, ErrGachaRedeemCode)
}

func TestGachaSignedGiftValidatesAccountSignatureAndEnvelope(t *testing.T) {
	now := time.Date(2026, 12, 9, 12, 0, 0, 0, gameZone)
	sign := signedGiftUnitSigner(t)
	valid := gachaSignedGiftPayload{Version: 3, GiftID: "gift_1", UserID: 7, Resources: map[string]int{"token": 3}, ExpiresAt: now.Add(time.Hour).Unix()}
	code := sign(valid)
	got, err := decodeGachaSignedGift(7, code, now)
	require.NoError(t, err)
	require.Equal(t, valid, *got)
	for _, userID := range []int{-1, 0, 8} {
		_, err := decodeGachaSignedGift(userID, code, now)
		require.ErrorIs(t, err, ErrGachaRedeemCode)
	}
	for name, change := range map[string]func(*gachaSignedGiftPayload){
		"version":          func(p *gachaSignedGiftPayload) { p.Version = 2 },
		"account":          func(p *gachaSignedGiftPayload) { p.UserID = 8 },
		"empty-id":         func(p *gachaSignedGiftPayload) { p.GiftID = "" },
		"invalid-id":       func(p *gachaSignedGiftPayload) { p.GiftID = "gift:other" },
		"long-id":          func(p *gachaSignedGiftPayload) { p.GiftID = strings.Repeat("x", 81) },
		"expires-now":      func(p *gachaSignedGiftPayload) { p.ExpiresAt = now.Unix() },
		"expired":          func(p *gachaSignedGiftPayload) { p.ExpiresAt = now.Unix() - 1 },
		"negative-expiry":  func(p *gachaSignedGiftPayload) { p.ExpiresAt = -1 },
		"empty-resources":  func(p *gachaSignedGiftPayload) { p.Resources = map[string]int{} },
		"unknown-resource": func(p *gachaSignedGiftPayload) { p.Resources = map[string]int{"not-an-item": 1} },
		"shards":           func(p *gachaSignedGiftPayload) { p.Resources = map[string]int{"shard:c04": 1} },
		"zero-amount":      func(p *gachaSignedGiftPayload) { p.Resources = map[string]int{"token": 0} },
		"negative-amount":  func(p *gachaSignedGiftPayload) { p.Resources = map[string]int{"token": -1} },
		"overflow-amount":  func(p *gachaSignedGiftPayload) { p.Resources = map[string]int{"token": gachaMaxResource + 1} },
	} {
		t.Run(name, func(t *testing.T) {
			payload := valid
			change(&payload)
			_, err := decodeGachaSignedGift(7, sign(payload), now)
			require.ErrorIs(t, err, ErrGachaRedeemCode)
		})
	}
	parts := strings.Split(code, ".")
	signature, err := base64.RawURLEncoding.DecodeString(parts[3])
	require.NoError(t, err)
	signature[0] ^= 1
	tampered := strings.Join(parts[:3], ".") + "." + base64.RawURLEncoding.EncodeToString(signature)
	for name, bad := range map[string]string{
		"tampered":          tampered,
		"newline-signature": strings.Join(parts[:3], ".") + "." + parts[3][:10] + "\n" + parts[3][10:],
		"padding":           code + "==",
		"extra-part":        code + ".x",
		"unknown-key":       strings.Replace(code, "synthetic-review-key", "other-key", 1),
		"oversized":         strings.Repeat("x", gachaRedeemCodeLimit+1),
	} {
		t.Run(name, func(t *testing.T) {
			_, err := decodeGachaSignedGift(7, bad, now)
			require.ErrorIs(t, err, ErrGachaRedeemCode)
		})
	}
	valid.ExpiresAt = 0
	_, err = decodeGachaSignedGift(7, sign(valid), now.AddDate(20, 0, 0))
	require.NoError(t, err)
}

func TestGachaSignedGiftIdentityAndCapacityAreAtomic(t *testing.T) {
	now := time.Date(2026, 12, 9, 12, 0, 0, 0, gameZone)
	sign := signedGiftUnitSigner(t)
	payload := gachaSignedGiftPayload{Version: 3, GiftID: "stable-identity", UserID: 7, Resources: map[string]int{"gold": 5, "token": 3}}
	code := sign(payload)
	state := newGachaState(now)
	require.NoError(t, syncGachaMailbox(state))
	state.Token = gachaMaxResource - 2
	gold := state.Gold
	receipt := &GachaActionResult{}
	require.ErrorIs(t, applyGachaSealedGift(7, state, code, receipt, now), ErrGachaCapacity)
	require.Equal(t, gold, state.Gold)
	require.False(t, state.Mailbox.Redeemed["signed:v3:stable-identity"])
	require.Empty(t, receipt.Drops)
	state.Token--
	require.NoError(t, applyGachaSealedGift(7, state, code, receipt, now))
	require.Equal(t, gachaMaxResource, state.Token)
	require.Equal(t, gold+5*gachaGoldUnit, state.Gold)
	require.ErrorIs(t, applyGachaSealedGift(7, state, code, &GachaActionResult{}, now), ErrGachaRedeemCode)
	rotated := signedGiftUnitSigner(t)
	payload.Resources = map[string]int{"gold": 1}
	require.ErrorIs(t, applyGachaSealedGift(7, state, rotated(payload), &GachaActionResult{}, now), ErrGachaRedeemCode)
	require.Equal(t, gold+5*gachaGoldUnit, state.Gold)
}
