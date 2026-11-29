from pathlib import Path
import re

root = Path('/src')
prior = root / 'docs/pr-3-evidence/harness'
adapter = (prior / 'adapter.go.example').read_text()
adapter = adapter.replace('\n\t"gorm.io/driver/sqlite"', '')
adapter = adapter.replace('sqlite.Open(common.SQLitePath)', 'reviewDialector()')
adapter = re.sub(r'^func lockForUpdate.*\n', '', adapter, flags=re.M)
Path('model/adapter.go').write_text(adapter)
common = (prior / 'common.go.example').read_text()
Path('common/common.go').write_text(common + '\ntype RawMessage = json.RawMessage\nconst UserStatusDisabled = 2\n')

source = (root / 'backend/model/gacha_game_test.go').read_text(encoding='utf-8')
helpers = '''package model_test
import (
    "bytes"
    "context"
    "fmt"
    "net/http"
    "net/http/httptest"
    "strings"
    "sync"
    "sync/atomic"
    "testing"
    "time"
    "github.com/QuantumNous/new-api/common"
    "github.com/QuantumNous/new-api/model"
    "github.com/gin-gonic/gin"
    "github.com/stretchr/testify/require"
    "gorm.io/gorm/logger"
)
var gachaTestUserSequence atomic.Int64
const gachaTestRunID = "consolidated-review"
'''
recorder = re.search(r'^type gachaSchemaRecorder struct \{.*?^func \(r \*gachaSchemaRecorder\) Trace\(.*?^\}', source, re.M | re.S)
if not recorder:
    raise ValueError('Missing schema recorder in the game test helpers')
helpers += recorder.group() + '\n'
for name in ['gachaUser', 'gachaState', 'seedGachaState', 'strongGachaState', 'gachaRequest']:
    (function,) = re.findall(rf'^func {name}\(.*?^\}}$', source, re.M | re.S)
    helpers += function + '\n'
Path('model/fixtures_test.go').write_text(helpers, encoding='utf-8')

battle_source = (root / 'backend/model/gacha_game_battle_test.go').read_text(encoding='utf-8')
(battle_state,) = re.findall(r'^func battleTestState\(.*?^\}$', battle_source, re.M | re.S)
Path('model/battle_fixtures_test.go').write_text('package model\nimport "slices"\n' + battle_state + '\n', encoding='utf-8')

market = '''package model_test
import (
    "net/http"
    "sync"
    "testing"
    "time"
    "github.com/QuantumNous/new-api/controller"
    "github.com/QuantumNous/new-api/model"
    "github.com/google/uuid"
    "github.com/stretchr/testify/assert"
    "github.com/stretchr/testify/require"
)
'''
mail_source = (root / 'backend/model/gacha_voyage_sweep_test.go').read_text(encoding='utf-8')
for name in ['requireGachaTestMail', 'claimGachaTestMail']:
    (function,) = re.findall(rf'^func {name}\(.*?^\}}$', mail_source, re.M | re.S)
    market += function + '\n'
market += '''func runGachaMarketAndBalanceMatrix(t *testing.T, clock time.Time) {
    local := clock.In(time.FixedZone("Beijing", 8*3600))
    now := time.Date(local.Year(), local.Month(), local.Day(), 12, 0, 0, 0, local.Location())
'''
for name in [
    'shop_spending_is_atomic_idempotent_and_personally_stocked',
    'last_copy_of_one_offer_settles_once',
    'parallel_shop_purchases_cannot_overdraw_tokens',
    'retired_token_exchange_cannot_spend_a_wallet_or_mint_tokens',
    'token_exchange_validates_amount_and_capacity_before_debit',
    'expired_runs_and_uncapped_tokens_preserve_full_balance_rewards',
]:
    (block,) = re.finditer(rf'^([ \t]+)t\.Run\("{name}", func\(t \*testing\.T\) \{{.*?^\1\}}\)$', source, re.M | re.S)
    market += block.group() + '\n'
Path('model/market_and_balance_test.go').write_text(market + '}\n', encoding='utf-8')
