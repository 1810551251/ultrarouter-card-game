package model

import (
	"github.com/stretchr/testify/require"
	"testing"
	"time"
)

func TestSevenLodgesIndependentOfFullContractsAndClaims(t *testing.T) {
	s, now := dispatchTestState(t)
	require.NoError(t, normalizeGachaProgression(s, now, DefaultGachaProgressionConfig()))
	p := s.Progression
	for i := range p.Days {
		p.Days[i].MarksClaimed = true
	}
	for i := range p.Weeks {
		p.Weeks[i].Claimed = true
	}
	for _, kind := range gachaProgressionActivities {
		recordGachaProgressionActivity(s, kind, now)
		recordGachaProgressionActivity(s, kind, now)
	}
	w := &p.Weeks[len(p.Weeks)-1]
	require.Len(t, w.Seven.Activities, 7)
	marks, permits := p.Marks, p.Permits
	for _, n := range []int{3, 5, 7} {
		in := GachaActionIntent{Action: "seven_claim", ItemID: &w.Week, Count: &n}
		girl := "c01"
		if n == 7 {
			in.GirlID = &girl
		}
		require.NoError(t, validateGachaProgressionIntent(in))
		require.NoError(t, claimSevenLodges(s, in, &GachaActionResult{}))
		require.Error(t, claimSevenLodges(s, in, &GachaActionResult{}))
	}
	require.Equal(t, marks+60, p.Marks)
	require.Equal(t, permits+5, p.Permits)
	require.Equal(t, 1, s.Mats["constellation_badge"])
	weekLater := now.AddDate(0, 0, 7)
	require.NoError(t, normalizeGachaProgression(s, weekLater, DefaultGachaProgressionConfig()))
	require.Len(t, p.Weeks, 2)
	require.Len(t, p.Weeks[0].Seven.Activities, 7)
	require.Empty(t, p.Weeks[1].Seven.Activities)
}

func TestDispatchMidnightGraceAndExactExpiry(t *testing.T) {
	for _, hour := range []int{3, 4} {
		t.Run(time.Duration(hour).String(), func(t *testing.T) {
			s, now := dispatchTestState(t)
			day := s.Daily.Date
			girl := "c01"
			sign := dispatchTestIntent("contract_sign", day, "courier", 0)
			sign.GirlID = &girl
			require.NoError(t, applyGachaDispatch(s, sign, &GachaActionResult{}, now))
			s.Daily.Dispatch.Contract.Progress = 1
			snapshot := GachaRunSnapshot{Squad: []string{girl}}
			issueGachaDispatch(s, gachaStage("s1"), &snapshot)
			next := time.Date(now.Year(), now.Month(), now.Day()+1, hour, 0, 0, 0, gameZone)
			regenGachaState(s, next)
			require.NoError(t, syncGachaDispatch(s, 17, next))
			settleGachaDispatch(s, gachaStage("s1"), &snapshot, &GachaBattleReport{TotalN: 1, AliveN: 1}, &GachaFinishResult{Win: true}, next)
			claim := dispatchTestIntent("dispatch_contract_claim", day, "", 0)
			err := applyGachaDispatch(s, claim, &GachaActionResult{}, next)
			if hour == 3 {
				require.NoError(t, err)
				require.Equal(t, 4, s.Mats["gear_plate"])
				require.Error(t, applyGachaDispatch(s, claim, &GachaActionResult{}, next))
			} else {
				require.Error(t, err)
				require.Zero(t, s.Mats["gear_plate"])
			}
			require.Nil(t, s.Daily.Dispatch.Contract)
		})
	}
}

func TestDispatchUsesVoyageSquadAndSnapshotsRules(t *testing.T) {
	s, now := dispatchTestState(t)
	s.ModeSquads = map[string][]string{"voyage": {"c01"}}
	ids, source := gachaResolvedSquad(s, "voyage")
	require.Equal(t, []string{"c01"}, ids)
	require.Equal(t, "mode_squads.voyage", source)
	ids[0] = "c08"
	require.Equal(t, "c01", s.ModeSquads["voyage"][0])
	day, girl := s.Daily.Date, "c01"
	sign := dispatchTestIntent("contract_sign", day, "courier", 0)
	sign.GirlID = &girl
	require.NoError(t, applyGachaDispatch(s, sign, &GachaActionResult{}, now))
	require.Equal(t, gachaDispatchContractVersion, s.Daily.Dispatch.Contract.RuleVersion)
	s.Daily.Dispatch.Contract.Rule.Reward["gear_plate"] = 123
	require.Equal(t, 4, dispatchClause("courier").Reward["gear_plate"])
}
