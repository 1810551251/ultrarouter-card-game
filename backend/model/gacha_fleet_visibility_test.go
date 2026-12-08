package model

import (
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/require"
)

func TestFleetIndexesClosedRecruitmentAndPublicBreakthrough(t *testing.T) {
	now := time.Date(2026, 12, 7, 12, 0, 0, 0, gameZone)
	_, owner := guildTestState(now)
	owner.Code, owner.Name, owner.LeaderID, owner.Listed = "00000007", "闭招公会", 7, false
	owner.Members = []GachaGuildMember{{UserID: 7, Role: "leader"}}
	state := &GachaGameState{
		Girls: map[string]*GachaOwnedGirl{
			"c01": {Level: 70, Star: 9, Awakening: 2, Training: &GachaCardTraining{Grade: 6, Plus: 3, Effort: map[string]int{"hp": 200}, Skills: map[string]int{"normal": 9}}},
		},
		Squad: []string{"c01"},
		Guild: owner,
	}
	require.True(t, validGachaGuildOwner(state.Guild, 7, "00000007"))
	columns, err := gachaFleetIndex(7, state)
	require.NoError(t, err)
	require.Equal(t, 1, columns["fleet_members"])
	require.Equal(t, "闭招公会", columns["fleet_name"])
	require.Zero(t, columns["fleet_score"])
	var portrait GachaFleetPortrait
	require.NoError(t, common.Unmarshal([]byte(columns["fleet_portrait"].(string)), &portrait))
	require.Len(t, portrait.Team, 1)
	require.Equal(t, &GachaPublicTraining{Grade: 6, Plus: 3}, portrait.Team[0].Training)
	require.Equal(t, 2, portrait.Team[0].Awakening)
	require.NotContains(t, columns["fleet_portrait"], "effort")
	require.NotContains(t, columns["fleet_portrait"], "skills")
	state.Guild.Listed = true
	listed, err := gachaFleetIndex(7, state)
	require.NoError(t, err)
	require.Equal(t, columns, listed, "recruitment visibility must not change ranking indexes")
	member, err := gachaFleetIndex(8, state)
	require.NoError(t, err)
	require.Zero(t, member["fleet_members"], "member copies must not create duplicate guild rankings")
}
