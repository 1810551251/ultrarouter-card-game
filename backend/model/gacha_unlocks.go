package model

import (
	"slices"
	"strings"
)

// Shared with the client through the profile. Only the saved captain level
// participates in authorization. No client-supplied level or guide receipt.
var gachaFeatureLevels = map[string]int{
	"upgrade": 2, "archive": 2, "bag": 2, "seven-day": 2, "gacha": 3, "codex": 3, "shop": 4, "resources": 4,
	"skills": 5, "multi": 6, "growth": 7, "weapon": 8, "hard": 8, "friends": 9, "ranking": 9,
	"training": 10, "tower": 11, "overview": 12, "adventure": 13, "recovery": 14, "nightmare": 15,
	"arena": 16, "festival": 17, "gold": 18, "fleet": 20, "bonds": 21, "modes": 22,
	"cases": 23, "guildwar": 24, "almanac": 25, "bounty": 26, "effort": 28, "worldboss": 30,
	"vigil": 32, "carry": 34, "dispatch": 36, "gems": 38, "awakening": 40,
	"world": 42, "dual": 44, "talent": 46, "sigil": 48, "chips": 50, "secondary": 55,
	"rune": 58, "curios": 62, "individual": 66, "potential": 72, "whale": 90,
	"gearStar": 19, "weaponAwake": 41, "sigilRefine": 52, "chipProtocol": 56, "curioReforge": 68,
}

func captainCanUse(s *GachaGameState, feature string) bool {
	return feature == "" || (s.Captain != nil && s.Captain.Level >= gachaFeatureLevels[feature])
}

func voyageFeature(stage string) string {
	if p := gachaVoyage.Stages[stage]; p != nil {
		switch p.Kind {
		case "resources", "hard", "nightmare":
			return p.Kind
		case "rift":
			return "sigil"
		}
	}
	switch stage {
	case "expedition", "weekly_boss":
		return "modes"
	case "training":
		return "growth"
	case "dual_trial":
		return "dual"
	}
	if strings.HasPrefix(stage, "trial_") {
		return "awakening"
	}
	return ""
}

func firstVoyagePending(s *GachaGameState) bool {
	return s.FirstVoyage && s.Captain != nil && s.Captain.Level == 1
}
func allowVoyageStart(s *GachaGameState, id string) bool {
	if firstVoyagePending(s) {
		return id == gachaVoyage.Chapters[0].Routes["story"][0]
	}
	return captainCanUse(s, voyageFeature(id))
}

// Seven-day objectives retain their calendar and progress. Check each theme
// independently because, for example, skills open before equipment.
var sevenDayFeatures = [...]string{"", "upgrade", "weapon", "skills", "gems", "chips", "curios", "carry"}

var sevenDaySupplyFeatures = map[string]string{
	"d1_sup2": "training", "d2_sup2": "gearStar", "d3_sup1": "effort",
	"d3_sup2": "potential", "d7_sup1": "sigil", "d7_sup2": "rune",
}

func sevenDayThemeOpen(s *GachaGameState, day int) bool {
	return day > 0 && day < len(sevenDayFeatures) && captainCanUse(s, sevenDayFeatures[day])
}

func gachaActionFeature(in GachaActionIntent) string {
	action := in.Action
	if strings.HasPrefix(action, "seven_day_") {
		return "seven-day"
	}
	if slices.Contains(dispatchActions, action) {
		return "dispatch"
	}
	switch action {
	case "level", "card_feed", "use_manual":
		return "upgrade"
	case "star":
		return "overview"
	case "card_breakthrough":
		return "training"
	case "shard_decompose", "salvage_dust", "card_rebirth", "card_dismantle", "card_recycle_copy":
		return "recovery"
	case "weapon_awaken":
		return "weaponAwake"
	case "gear_star":
		return "gearStar"
	case "sigil_refine":
		return "sigilRefine"
	case "chip4_protocol":
		return "chipProtocol"
	case "curio_reforge", "curio_choose":
		return "curioReforge"
	case "weapon_engrave":
		return "rune"
	case "shop", "shop_refresh":
		if in.ItemID != nil {
			name := *in.ItemID
			if item := gachaShopItem(name); action == "shop" && item != nil {
				name = item.Shop
			}
			switch name {
			case "arena":
				return "arena"
			case "expedition":
				return "modes"
			case "card":
				return "recovery"
			case "dungeon":
				return "resources"
			}
		}
		return "shop"
	case "token_exchange":
		return "shop"
	case "gacha", "summon_chest", "summon_choice", "shard_unlock":
		return "gacha"
	case "draw_gems":
		return "gems"
	case "draw_chips":
		return "chips"
	case "use_gear_material_box":
		return "weapon"
	case "choice_chest_open", "use_stamina_pack", "use_gold_pouch":
		return "bag"
	case "teams_save":
		return "dual"
	case "artifact_rebirth":
		if in.ItemID != nil {
			if _, ok := parseGachaCurio(*in.ItemID); ok {
				return "curios"
			}
			if entry, ok := parseGachaArtifactKey(*in.ItemID); ok && entry.ChipV4 != nil {
				return "chips"
			}
		}
		return "gems"
	case "convert_tickets":
		if in.ItemID != nil && strings.Contains(*in.ItemID, "chip") {
			return "chips"
		}
		return "gems"
	case "voyage_chest":
		return "upgrade"
	case "multi", "talent":
		return action
	case "gold_draw":
		return "gold"
	case "awakening", "awakening_branch", "awakening_preview", "trial_diagnosis":
		return "awakening"
	case "expedition_route":
		return "modes"
	case "contract_claim", "daily_contract_claim", "contract_shop", "contract_style", "wish", "weekly_claim", "mainline_claim", "starter_select", "seven_claim", "daily_permits":
		return "growth"
	case "mode_squad":
		if in.Choice != nil {
			switch *in.Choice {
			case "world_boss":
				return "worldboss"
			case "adventure":
				return "adventure"
			case "weekly_boss", "expedition":
				return "modes"
			}
		}
	case "voyage_sweep", "voyage_attempt_buy":
		if in.ItemID != nil {
			return voyageFeature(*in.ItemID)
		}
	}
	if strings.HasPrefix(action, "world_boss_") {
		return "worldboss"
	}
	prefix, _, _ := strings.Cut(action, "_")
	switch prefix {
	case "almanac", "whale", "festival", "ladder", "room", "arena", "guildwar", "tower", "adventure", "bounty", "vigil", "carry", "sigil", "rune", "potential", "effort", "secondary", "world":
		if prefix == "ladder" || prefix == "room" {
			return "arena"
		}
		return prefix
	case "contract":
		return "dispatch"
	case "guild":
		return "fleet"
	case "friend":
		return "friends"
	case "dual":
		return "dual"
	case "skill":
		return "skills"
	case "gear", "weapon":
		return "weapon"
	case "iv":
		return "individual"
	case "gem", "gem2":
		return "gems"
	case "chip", "chip4":
		return "chips"
	case "curio":
		return "curios"
	case "case":
		return "cases"
	case "cipher":
		return "dispatch"
	}
	return ""
}

func checkGachaAccess(s *GachaGameState, in GachaActionIntent) error {
	// Existing matches and escrow must always remain recoverable.
	switch in.Action {
	case "room_leave", "arena_cancel", "guild_leave", "whale_abandon":
		return nil
	}
	if firstVoyagePending(s) || !captainCanUse(s, gachaActionFeature(in)) {
		return ErrGachaCultivationLocked
	}
	return nil
}
