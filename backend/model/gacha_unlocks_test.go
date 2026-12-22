package model

import (
	"testing"
	"time"
)

func TestCaptainUnlockBoundaries(t *testing.T) {
	s := newGachaState(time.Now())
	for action, level := range map[string]int{"card_feed": 2, "skill_point": 5, "shard_decompose": 14, "use_gear_material_box": 8, "card_breakthrough": 10, "star": 12, "guild_join": 20, "guildwar_signup": 24, "world_boss_squad": 30, "world_boss_challenge": 30, "awakening": 40, "gem2_feed": 38, "chip4_draw": 50, "curio_draw": 62, "iv_roll": 66, "potential_upgrade": 72, "teams_save": 44, "artifact_rebirth": 38, "sigil_craft": 48, "sigil_refine": 52, "gear_star": 19, "weapon_awaken": 41, "chip4_protocol": 56, "curio_reforge": 68} {
		in := GachaActionIntent{Action: action}
		s.Captain.Level = level - 1
		if checkGachaAccess(s, in) == nil {
			t.Errorf("%s opened at %d", action, level-1)
		}
		s.Captain.Level = level
		if err := checkGachaAccess(s, in); err != nil {
			t.Errorf("%s still locked at %d", action, level)
		}
	}
}
func TestFirstVoyageAccess(t *testing.T) {
	s := newGachaState(time.Now())
	if firstVoyagePending(s) {
		t.Fatal("existing save must not enter onboarding")
	}
	s.FirstVoyage = true
	if !allowVoyageStart(s, "s1") || allowVoyageStart(s, "s2") || checkGachaAccess(s, GachaActionIntent{Action: "squad"}) == nil {
		t.Fatal("first sortie must be limited to first story stage")
	}
	s.FirstVoyage = false
	if !allowVoyageStart(s, "s2") || allowVoyageStart(s, "expedition") {
		t.Fatal("normal story access after first fight")
	}
	for name, p := range gachaVoyage.Stages {
		if p.Kind == "resources" && allowVoyageStart(s, name) {
			t.Fatal("resource access too early")
		}
	}
}
