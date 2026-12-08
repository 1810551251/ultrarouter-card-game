package model

import (
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"gorm.io/gorm"
)

var (
	ErrGachaGuildNoticeConflict   = errors.New("guild notice version changed")
	ErrGachaGuildNoticePermission = errors.New("guild notice permission denied")
	ErrGachaGuildNoticeText       = errors.New("guild notice must contain 1 to 500 unicode code points")
)

type GachaGuildNotice struct {
	Text       string `json:"text"`
	Version    int    `json:"version"`
	EditorID   int    `json:"editor_id"`
	EditorName string `json:"editor_name"`
	EditorRole string `json:"editor_role"`
	UpdatedAt  int64  `json:"updated_at"`
}

func validateGuildNoticeIntent(in GachaActionIntent) error {
	if in.Count == nil || *in.Count < 0 || *in.Count >= gachaMaxResource || in.ItemID == nil || in.GirlID != nil || in.Squad != nil || in.Materials != nil || in.Choice != nil || in.Config != nil || in.OpponentID != nil || in.StakeE != nil || in.QueueID != nil || in.RoomID != nil {
		return ErrGachaIntent
	}
	text := *in.ItemID
	if !utf8.ValidString(text) || strings.ContainsRune(text, '\x00') {
		return ErrGachaGuildNoticeText
	}
	if in.Enabled != nil {
		if !*in.Enabled || text != "" {
			return ErrGachaIntent
		}
		return nil // explicit clear, never inferred from an empty editor
	}
	if strings.TrimSpace(text) == "" || utf8.RuneCountInString(text) > 500 {
		return ErrGachaGuildNoticeText
	}
	return nil
}

func applyGuildNotice(owner *GachaGuildState, actor int, in GachaActionIntent, now time.Time) error {
	if err := validateGuildNoticeIntent(in); err != nil {
		return err
	}
	if owner == nil || !guildCanManage(owner, actor) {
		return ErrGachaGuildNoticePermission
	}
	version := 0
	if owner.Notice != nil {
		version = owner.Notice.Version
	}
	if *in.Count != version {
		return ErrGachaGuildNoticeConflict
	}
	name := ""
	for _, member := range owner.Members {
		if member.UserID == actor {
			name = member.Name
		}
	}
	if name == "" {
		return ErrGachaGuildNoticePermission
	}
	owner.Notice = &GachaGuildNotice{Text: *in.ItemID, Version: version + 1, EditorID: actor, EditorName: name, EditorRole: guildRole(owner, actor), UpdatedAt: now.UnixMilli()}
	return nil
}

// Only an authenticated foreground request updates presence. Updating another
// player's guild state, rewards or offline battle must never mark them online.
func TouchGachaPresence(userID int, now time.Time) error {
	if userID <= 0 {
		return ErrGachaIntent
	}
	return touchGachaPresence(DB, userID, now)
}

func touchGachaPresence(tx *gorm.DB, userID int, now time.Time) error {
	return tx.Model(&GachaPlayer{}).Where("user_id = ? AND last_seen_at < ?", userID, now.UnixMilli()-30000).UpdateColumn("last_seen_at", now.UnixMilli()).Error
}

func guildMemberPresence(tx *gorm.DB, members []GachaGuildMember, now time.Time) error {
	ids := make([]int, len(members))
	for i, m := range members {
		ids[i] = m.UserID
	}
	var players []GachaPlayer
	if err := tx.Select("user_id", "last_seen_at").Where("user_id IN ?", ids).Find(&players).Error; err != nil {
		return err
	}
	times := map[int]int64{}
	for _, player := range players {
		times[player.UserID] = player.LastSeenAt
	}
	for i := range members {
		seen := times[members[i].UserID]
		members[i].LastSeenAt = seen
		members[i].Online = seen > 0 && seen <= now.UnixMilli() && now.UnixMilli()-seen < 90000
	}
	return nil
}
