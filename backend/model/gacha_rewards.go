package model

import (
	"fmt"
	"math"
)

func earnGachaBattleTokens(state *GachaGameState, token int) error {
	if token < 0 || state.Daily.TokenGained < 0 || state.Daily.TokenGained > math.MaxInt-token {
		return ErrGachaRunState
	}
	if state.Token > gachaMaxResource-token {
		return ErrGachaCapacity
	}
	state.Token += token
	state.Daily.TokenGained += token
	return nil
}

func awardGachaGameRewards(state *GachaGameState, stage *GachaStage, snapshot *GachaRunSnapshot, report *GachaBattleReport, result *GachaFinishResult) error {
	token, err := gachaRandomRange(stage.TokenRange)
	if err != nil {
		return err
	}
	if snapshot.MultiUsed {
		token *= 2
	}
	if err := earnGachaBattleTokens(state, token); err != nil {
		return err
	}
	result.Drops = append(result.Drops, fmt.Sprintf("代币 x%d", token))
	gold, err := gachaRandomRange(stage.Gold)
	if err != nil {
		return err
	}
	if math.IsNaN(report.GoldBonus) || report.GoldBonus < 0 || report.GoldBonus > 0.3 {
		return ErrGachaRunState
	}
	gold = int(math.Round(float64(gold) * (1 + report.GoldBonus)))
	if state.Gold > gachaMaxResource-gold {
		return ErrGachaFunds
	}
	state.Gold += gold
	result.Drops = append(result.Drops, fmt.Sprintf("金币 x%d", gold))
	if err := awardGachaExperience(state, ownedRunSquad(snapshot), stage.Exp, &result.Drops); err != nil {
		return err
	}
	material, err := gachaRandomRange(stage.Mat)
	if err != nil {
		return err
	}
	if math.IsNaN(report.MaterialBonus) || report.MaterialBonus < 0 || report.MaterialBonus > 0.20 {
		return ErrGachaRunState
	}
	material = int(math.Round(float64(material) * (1 + report.MaterialBonus)))
	if state.Mats[stage.MatKey] > gachaMaxResource-material {
		return ErrGachaFunds
	}
	state.Mats[stage.MatKey] += material
	matNames := map[string]string{"mat_r": "微光结晶", "mat_sr": "元素结晶", "mat_ssr": "星屑"}
	result.Drops = append(result.Drops, fmt.Sprintf("%s x%d", matNames[stage.MatKey], material))
	gemDrop, err := gachaChance(0.18)
	if err != nil {
		return err
	}
	if gemDrop {
		gemIDs := []string{"ruby", "jade", "sapphire", "wind", "amethyst"}
		if family, ok := gachaSigilFamilies[stage.LootFamily]; ok && snapshot.RulesVersion >= 2 {
			gemIDs = family.GemPool
		}
		gemIndex, err := gachaRandom(len(gemIDs))
		if err != nil {
			return err
		}
		gemID := gemIDs[gemIndex]
		item, err := newGachaGem(gemID, gachaArtifactGrades.GemDefault)
		if err != nil {
			return err
		}
		gemID = item.id()
		if state.GemInventory[gemID] >= gachaMaxResource {
			return ErrGachaFunds
		}
		state.GemInventory[gemID]++
		result.Drops = append(result.Drops, item.name()+" x1")
	}
	for _, drop := range []struct {
		rarity string
		rate   float64
		count  int
	}{{"R", stage.ShardR, 5}, {"SR", stage.ShardSR, 3}, {"SSR", stage.ShardSSR, 2}} {
		ok, err := gachaChance(drop.rate)
		if err != nil {
			return err
		}
		if !ok {
			continue
		}
		element := ""
		if family, ok := gachaSigilFamilies[stage.LootFamily]; ok && snapshot.RulesVersion >= 2 {
			element = family.Element
		}
		girl, err := pickGachaSourceGirl(drop.rarity, "voyage", element, gachaRandom)
		if err != nil {
			return err
		}
		if err := grantGachaSourceShards(state, girl, "voyage", drop.count); err != nil {
			return err
		}
		result.Drops = append(result.Drops, fmt.Sprintf("%s碎片 x%d", girl.Name, drop.count))
	}
	bonus, err := gachaChance(0.08)
	if err != nil {
		return err
	}
	if bonus {
		if state.Multi >= gachaMaxResource {
			return ErrGachaFunds
		}
		state.Multi++
		result.Drops = append(result.Drops, "双倍卡 x1")
	}
	if err := awardGachaSigilLoot(state, stage, snapshot, result); err != nil {
		return err
	}
	state.Cleared[stage.ID] = true
	result.IsBest = report.Stars > state.Stars[stage.ID]
	if result.IsBest {
		state.Stars[stage.ID] = report.Stars
	}
	return nil
}
