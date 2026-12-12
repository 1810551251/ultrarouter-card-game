package model

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/ed25519"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"io"
	"os"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
)

const gachaSealedGiftPrefix = "SG3."
const gachaLegacyGiftPrefix = "SG2."
const gachaRedeemCodeLimit = 8192

var gachaGiftIDPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{1,80}$`)

type gachaSignedGiftConfig struct {
	Version int               `json:"version"`
	Keys    map[string]string `json:"keys"`
}

type gachaSignedGiftPayload struct {
	Version   int            `json:"v"`
	GiftID    string         `json:"gift_id"`
	UserID    int            `json:"user_id"`
	Resources map[string]int `json:"resources"`
	ExpiresAt int64          `json:"expires_at"`
}

func decodeGachaGiftBase64(value string) ([]byte, error) {
	raw, err := base64.RawURLEncoding.Strict().DecodeString(value)
	if err != nil || base64.RawURLEncoding.EncodeToString(raw) != value {
		return nil, ErrGachaRedeemCode
	}
	return raw, nil
}

func readGachaSignedGiftKey(keyID string) (ed25519.PublicKey, error) {
	path := os.Getenv("GACHA_REDEEM_PUBLIC_KEYS")
	if path == "" {
		return nil, ErrGachaRedeemCode
	}
	file, err := os.Open(path)
	if err != nil {
		return nil, ErrGachaRedeemCode
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, 131073))
	if err != nil || len(data) > 131072 {
		return nil, ErrGachaRedeemCode
	}
	var config gachaSignedGiftConfig
	if common.Unmarshal(data, &config) != nil || config.Version != 3 || len(config.Keys) == 0 || len(config.Keys) > 64 {
		return nil, ErrGachaRedeemCode
	}
	// Only keys explicitly trusted by this host may authorize new rewards.
	key, err := decodeGachaGiftBase64(config.Keys[keyID])
	if err != nil || len(key) != ed25519.PublicKeySize {
		return nil, ErrGachaRedeemCode
	}
	return ed25519.PublicKey(key), nil
}

func decodeGachaSignedGift(userID int, code string, now time.Time) (*gachaSignedGiftPayload, error) {
	if userID <= 0 || len(code) > gachaRedeemCodeLimit {
		return nil, ErrGachaRedeemCode
	}
	parts := strings.Split(code, ".")
	if len(parts) != 4 || parts[0] != "SG3" || !gachaGiftIDPattern.MatchString(parts[1]) {
		return nil, ErrGachaRedeemCode
	}
	verifyKey, err := readGachaSignedGiftKey(parts[1])
	if err != nil {
		return nil, ErrGachaRedeemCode
	}
	signature, err := decodeGachaGiftBase64(parts[3])
	if err != nil || !ed25519.Verify(verifyKey, []byte("gacha-redeem-sign/v3:"+strings.Join(parts[:3], ".")), signature) {
		return nil, ErrGachaRedeemCode
	}
	plain, err := decodeGachaGiftBase64(parts[2])
	if err != nil {
		return nil, ErrGachaRedeemCode
	}
	var payload gachaSignedGiftPayload
	if common.Unmarshal(plain, &payload) != nil || payload.Version != 3 || payload.UserID != userID ||
		!gachaGiftIDPattern.MatchString(payload.GiftID) ||
		len(payload.Resources) == 0 || len(payload.Resources) > 32 || payload.ExpiresAt < 0 ||
		payload.ExpiresAt > 0 && now.Unix() >= payload.ExpiresAt {
		return nil, ErrGachaRedeemCode
	}
	for id, amount := range payload.Resources {
		if strings.HasPrefix(id, "shard:") || amount < 1 || amount > gachaMaxResource {
			return nil, ErrGachaRedeemCode
		}
		if _, ok := gachaIssuedResource(&GachaGameState{}, id); !ok {
			return nil, ErrGachaRedeemCode
		}
	}
	return &payload, nil
}

func applyGachaSealedGift(userID int, state *GachaGameState, code string, receipt *GachaActionResult, now time.Time) error {
	if strings.HasPrefix(code, gachaLegacyGiftPrefix) {
		return applyGachaLegacyGift(userID, state, code, receipt, now)
	}
	payload, err := decodeGachaSignedGift(userID, code, now)
	if err != nil {
		return err
	}
	if err := syncGachaMailbox(state); err != nil {
		return err
	}
	// Identity survives re-encoding and key rotation. The player lock, rewards,
	// consumed marker and request receipt all commit in the same transaction.
	marker := "signed:v3:" + payload.GiftID
	if state.Mailbox.Redeemed[marker] {
		return ErrGachaRedeemCode
	}
	scaleGachaGold(payload.Resources)
	if err := grantGachaDirectResources(state, payload.Resources, receipt, now); err != nil {
		return err
	}
	state.Mailbox.Redeemed[marker] = true
	receipt.Drops = append(receipt.Drops, "兑换成功，礼包已直接到账")
	return nil
}

type gachaSealedGiftConfig struct {
	Version    int            `json:"version"`
	KeyID      string         `json:"key_id"`
	Key        string         `json:"key"`
	VerifyKey  string         `json:"verify_key"`
	BindingKey string         `json:"binding_key"`
	Subject    string         `json:"subject"`
	Resources  map[string]int `json:"resources"`
	NotAfter   int64          `json:"not_after"`
}

type gachaSealedGiftPayload struct {
	Version   int            `json:"v"`
	Resources map[string]int `json:"resources"`
	ExpiresAt int64          `json:"expires_at"`
}

func readGachaSealedGiftConfig() (*gachaSealedGiftConfig, error) {
	path := os.Getenv("GACHA_REDEEM_CONFIG")
	if path == "" {
		return nil, ErrGachaRedeemCode
	}
	file, err := os.Open(path)
	if err != nil {
		return nil, ErrGachaRedeemCode
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, 131073))
	if err != nil || len(data) > 131072 {
		return nil, ErrGachaRedeemCode
	}
	var config gachaSealedGiftConfig
	if common.Unmarshal(data, &config) != nil || config.Version != 2 || len(config.Resources) == 0 || config.NotAfter < 0 {
		return nil, ErrGachaRedeemCode
	}
	return &config, nil
}

func decodeGachaSealedGift(userID int, code string, now time.Time) (map[string]int, error) {
	if userID <= 0 || len(code) > gachaRedeemCodeLimit {
		return nil, ErrGachaRedeemCode
	}
	parts := strings.Split(code, ".")
	if len(parts) != 4 || parts[0] != "SG2" || len(parts[1]) != 22 {
		return nil, ErrGachaRedeemCode
	}
	config, err := readGachaSealedGiftConfig()
	if err != nil || config.KeyID != parts[1] || config.NotAfter > 0 && now.Unix() >= config.NotAfter {
		return nil, ErrGachaRedeemCode
	}
	decode := decodeGachaGiftBase64
	verifyKey, err := decode(config.VerifyKey)
	if err != nil || len(verifyKey) != ed25519.PublicKeySize {
		return nil, ErrGachaRedeemCode
	}
	signature, err := decode(parts[3])
	if err != nil || !ed25519.Verify(ed25519.PublicKey(verifyKey), []byte("gacha-redeem-sign/v2:"+strings.Join(parts[:3], ".")), signature) {
		return nil, ErrGachaRedeemCode
	}
	key, err := decode(config.Key)
	if err != nil || len(key) != 32 {
		return nil, ErrGachaRedeemCode
	}
	bindingKey, err := decode(config.BindingKey)
	if err != nil || len(bindingKey) != 32 {
		return nil, ErrGachaRedeemCode
	}
	subject, err := decode(config.Subject)
	if err != nil || len(subject) != sha256.Size {
		return nil, ErrGachaRedeemCode
	}
	mac := hmac.New(sha256.New, bindingKey)
	mac.Write([]byte("gacha-redeem-account/v1:" + strconv.Itoa(userID)))
	if !hmac.Equal(subject, mac.Sum(nil)) {
		return nil, ErrGachaRedeemCode
	}
	sealed, err := decode(parts[2])
	if err != nil {
		return nil, ErrGachaRedeemCode
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, ErrGachaRedeemCode
	}
	aead, err := cipher.NewGCM(block)
	if err != nil || len(sealed) < 12+16 {
		return nil, ErrGachaRedeemCode
	}
	plain, err := aead.Open(nil, sealed[:12], sealed[12:], []byte("gacha-redeem/v2:"+config.KeyID))
	if err != nil {
		return nil, ErrGachaRedeemCode
	}
	var payload gachaSealedGiftPayload
	if common.Unmarshal(plain, &payload) != nil || payload.Version != 2 || len(payload.Resources) == 0 || len(payload.Resources) > 32 || payload.ExpiresAt < 0 || payload.ExpiresAt > 0 && now.Unix() >= payload.ExpiresAt {
		return nil, ErrGachaRedeemCode
	}
	for id, amount := range payload.Resources {
		maximum, ok := config.Resources[id]
		if !ok || strings.HasPrefix(id, "shard:") || amount < 1 || maximum < 1 || maximum > gachaMaxResource || amount > maximum {
			return nil, ErrGachaRedeemCode
		}
		if _, ok := gachaIssuedResource(&GachaGameState{}, id); !ok {
			return nil, ErrGachaRedeemCode
		}
	}
	return payload.Resources, nil
}

func applyGachaLegacyGift(userID int, state *GachaGameState, code string, receipt *GachaActionResult, now time.Time) error {
	resources, err := decodeGachaSealedGift(userID, code, now)
	if err != nil {
		return err
	}
	if err := syncGachaMailbox(state); err != nil {
		return err
	}
	marker := fmt.Sprintf("sealed:v2:%x", sha256.Sum256([]byte(code)))
	if state.Mailbox.Redeemed[marker] {
		return ErrGachaRedeemCode
	}
	scaleGachaGold(resources)
	if err := grantGachaDirectResources(state, resources, receipt, now); err != nil {
		return err
	}
	// ApplyGachaAction holds the player lock and commits this marker together
	// with the grant and request receipt; another request cannot claim it again.
	state.Mailbox.Redeemed[marker] = true
	receipt.Drops = append(receipt.Drops, "兑换成功，礼包已直接到账")
	return nil
}
