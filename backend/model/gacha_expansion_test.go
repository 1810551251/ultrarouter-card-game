package model

import (
	"strings"
	"testing"
	"time"
)

func TestGoldDrawEveryTicketAndVersion(t *testing.T) {
	counts := map[int]int{}
	for i := 0; i < 100; i++ {
		prize, err := gachaGoldDrawPrize(i)
		if err != nil {
			t.Fatal(err)
		}
		counts[prize]++
	}
	for _, p := range gachaGoldDrawRules.Prizes {
		if counts[p.Gold] != p.Weight {
			t.Fatalf("prize %d: %d != %d", p.Gold, counts[p.Gold], p.Weight)
		}
	}
	for _, roll := range []int{-1, 100} {
		if _, err := gachaGoldDrawPrize(roll); err == nil {
			t.Fatal("invalid random ticket accepted")
		}
	}
	s := newGachaState(time.Now())
	s.Gold = 5000 * gachaGoldUnit
	n := 1
	version := "gold-20261213-v3"
	in := GachaActionIntent{Action: "gold_draw", Choice: &s.Daily.Date, Count: &n, ItemID: &version}
	if err := validateGachaGoldDraw(in); err != nil {
		t.Fatal("must allow receipt lookup for old versions", err)
	}
	if err := applyGachaGoldDraw(s, in, &GachaActionResult{}); err != ErrGachaConcurrent || s.Gold != 5000*gachaGoldUnit || s.Daily.GoldDraws != 0 {
		t.Fatal("new draw accepted obsolete config", err)
	}
}

func TestGuildNoticePermissionsVersionsAndUnicode(t *testing.T) {
	owner := &GachaGuildState{LeaderID: 1, Members: []GachaGuildMember{{UserID: 1, Name: "会长", Role: "leader"}, {UserID: 2, Name: "副会长", Role: "deputy"}, {UserID: 3, Name: "成员", Role: "member"}}}
	text := strings.Repeat("😀", 500)
	v := 0
	in := GachaActionIntent{Action: "guild_notice", Count: &v, ItemID: &text}
	now := time.Now()
	if err := applyGuildNotice(owner, 3, in, now); err != ErrGachaGuildNoticePermission {
		t.Fatal("member edited notice", err)
	}
	if err := applyGuildNotice(owner, 2, in, now); err != nil {
		t.Fatal(err)
	}
	if owner.Notice.Text != text || owner.Notice.Version != 1 || owner.Notice.EditorID != 2 {
		t.Fatal("notice not preserved")
	}
	if err := applyGuildNotice(owner, 1, in, now); err != ErrGachaGuildNoticeConflict {
		t.Fatal("lost update", err)
	}
	v = 1
	text += "a"
	if err := applyGuildNotice(owner, 1, in, now); err != ErrGachaGuildNoticeText {
		t.Fatal("overlong unicode accepted", err)
	}
	text = " \n "
	if err := applyGuildNotice(owner, 1, in, now); err != ErrGachaGuildNoticeText {
		t.Fatal("blank notice accepted", err)
	}
	text = "changed"
	owner.Members[1].Role = "member"
	if err := applyGuildNotice(owner, 2, in, now); err != ErrGachaGuildNoticePermission {
		t.Fatal("demoted editor retained permission", err)
	}
	clear := true
	text = ""
	in.Enabled = &clear
	if err := applyGuildNotice(owner, 1, in, now); err != nil || owner.Notice.Text != "" || owner.Notice.Version != 2 {
		t.Fatal("explicit clear failed", err)
	}
}
