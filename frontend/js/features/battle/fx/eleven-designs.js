(function (root) {
  'use strict';

  // Second-pass visual direction. These are explicit preview scenarios, not battle rules.
  // Timed states describe what to draw; probabilities/resources remain in the card rules.
  const clone = value => JSON.parse(JSON.stringify(value));
  const shots = rows => rows.map(([start,end,label,caption]) => ({start,end,label,caption}));
  const cut = (caption) => [0,600,'立绘切入',caption];
  const variants = (...rows) => rows.map(([key,label,values={}]) => ({key,label,...values}));
  const event = (at,kind,label,target='primary') => ({at,kind,label,target});
  const commonBoundary = '本页为确定性视觉预演，分支是人为选定的演出情形，不执行概率、生命、伤害或资源结算。技能无效按同一目标整次技能阻挡全部段，无敌使用金盾弹开，控制保护只挡对应控制。没有实际事件时不伪造伤害数字、返怒、返资源、暴击或免费追击。高星和 proposal 强化不默认启用。';

  const definitions = {
    xs078: {
      palette:['#3B1F6B','#E9E4F5','#160D2B','#8E6BD1','#5FA895','#C0283C','#BFEFE6'],
      material:'夜紫体积雾、铜绿空铃、带雾白芯的细牵线；猎梦兽有完整胸肩、前爪、尖耳与红眼，惊惧兽为白青细长幽影。',
      minor:{director:'dream-summon',motif:'space',style:'room',motion:'channel',duration:2600,timing:[400,1500,700],hitTimes:[],targetMode:'enemy',targetCount:1,targetSelection:'highestAttack',summon:true,noImpact:true,
        shots:shots([[0,400,'空铃牵梦','铜绿双铃错相摆动，紫色涟漪荡开，两颗梦素碎成紫雾。'],[400,900,'白线缠腕','单根雾白线从腕边伸出，缠住梦源，月牙梦印与一缕困倦雾先出现。'],[900,1500,'侧翼开涡','白线另一端落入己方侧翼，椭圆梦涡向地面凹陷，雾沿前后景分层翻起。'],[1500,2200,'兽形破雾','先见爪与肩背，再见兽首；红眼猎梦兽低伏，或白青惊惧兽贴地蜿蜒。'],[2200,2600,'牵线留场','镜头回到双端可见的位置，兽形落位、两格寿命点亮，召唤当下不攻击。']]),
        variants:variants(['hunt','猎梦兽 · 红眼低伏',{flags:{beast:'hunt'},targetSelection:'highestAttack'}],['fear','惊惧兽 · 白青幽影',{flags:{beast:'fear'},targetSelection:'diagonal'}],
          ['hunt-followup','轮末延续 · 猎梦扑击',{director:'dream-hunt-followup',flags:{beast:'hunt',followup:true},summon:false,noImpact:false,cutin:false,targetMode:'column',targetCount:2,secondaryImpactScale:.28,durationMs:1000,chargeMs:200,travelMs:400,recoveryMs:400,hitTimes:[520],events:[event(520,'impact','梦源扑击与同列轻溅射','targets')],shots:shots([[0,200,'既有梦魇伏低','本轮召唤已结束，既有猎梦兽沿白线锁定梦源；宗拾夜不重复施法。'],[200,520,'贴线扑击','兽影沿绑定白线扑向梦源，前爪伸展。'],[520,750,'爪痕同落','主目标爪痕较重，同列另一人的溅射较轻，不额外选择新目标。'],[750,1000,'回到侧翼','兽影退回原侧翼，白线保留；不回梦素、不回怒、不接追击。']])}],
          ['fear-followup','轮末延续 · 惊惧声波',{director:'dream-fear-followup',flags:{beast:'fear',followup:true},summon:false,noImpact:false,cutin:false,targetMode:'enemy',targetCount:1,targetSelection:'diagonal',durationMs:1000,chargeMs:200,travelMs:400,recoveryMs:400,hitTimes:[520],events:[event(520,'impact','梦源声波','primary'),event(600,'rage-loss','灰金怒气散失','primary')],shots:shots([[0,200,'既有幽影昂首','本轮召唤已结束，既有惊惧兽朝绑定梦源昂首，不重复生成。'],[200,520,'白青声波','白青薄环沿牵线传到唯一梦源，兽身留在侧翼。'],[520,750,'惊惧减怒','声波命中，目标附近灰金碎点向外散去，不伪造伤害数字。'],[750,1000,'幽影归静','白青雾尾回落，白线保留；不回梦素、不回怒、不触发追击。']])}]),
        events:[event(220,'consume','2 梦素','caster'),event(790,'mark','梦源与困倦'),event(1500,'summon','侧翼梦魇','flank')],
        boundary:'梦源与侧翼梦魇先后成立；技能本身不造成伤害。无效／无敌使白线绷断且不出兽；无空位不施放。每轮末攻击和自然到期属于后续事件，不在牵梦结尾提前播放。参考视频只借用牵腕、梦印、浓雾成兽与低机位节奏，人物身份和阵容沿用卡包。'},
      ultimate:{director:'dream-parade',motif:'ink',style:'darkness',motion:'channel',duration:3400,timing:[600,1500,1300],hitTimes:[2100],targetMode:'allEnemies',targetCount:6,
        shots:shots([cut('夜紫渐变中一角铜铃轻摆，雾白梦纹沿边缘浮出，留出人物与战场。'),[600,1200,'梦路向前','深紫梦路由脚下铺向敌阵，路面星点沿透视次第点亮。'],[1200,2000,'暗波巡行','现有兽影原地伏低，仅双眼亮起；本体暗波沿梦路末端横扫全阵。'],[2000,2800,'全阵斩痕','各目标同时出现紫色斩痕，短促收缩与同向后仰形成一次全体落点。'],[2800,3400,'路隐兽留','梦路褪去，兽眼转暗，兽形继续留场；不增加召唤物攻击。']]),
        variants:variants(['parade','游行 · 暗波扫全阵',{flags:{reclaim:false,beasts:2}}],['reclaim','收梦 · 吞兽压一列',{director:'dream-reclaim',targetMode:'column',targetCount:2,durationMs:3800,chargeMs:600,travelMs:1500,recoveryMs:1700,hitTimes:[1900,2700,3020],flags:{reclaim:true,beasts:2},shots:shots([cut('空铃与夜紫梦纹切入；两只兽影在侧翼待命。'),[600,1100,'骤然收线','白线向施法者收紧，两只兽影被拉长，抬起的爪中途停住。'],[1100,1800,'兽影成潮','兽身沿白线塌成同一股深紫夜潮，侧翼召唤环开始闭合。'],[1800,2600,'夜潮压列','夜潮灌入梦源所在列，前后两处沉重落点同时形成。'],[2600,3200,'逐兽兑现','每消耗一只兽影，主目标多一道爪痕，最多两道，错开出现。'],[3200,3800,'空铃收束','兽形和侧翼环彻底消失，雾屑灰化，不回梦素、不补末轮攻击。']])}]),
        events:[event(2100,'impact','暗波扫阵','targets')],boundary:'游行不会吞兽或令梦魇额外出手；收梦仅消耗本人的梦魇，对梦源所在列重击，额外爪痕只落主目标。无存活梦源只能游行。两种梦魇消失均不返梦素；直接伤害唤醒后不补睡眠。'}
    },
    xs080:{
      palette:['#B8892B','#F2D27A','#14110F','#B3262E','#E8DCC0'],material:'暗金纸墨契纹、朱红印泥、旧纸纤维；文字纹与紫金细螺旋保持克制，避免画成白色提线。',
      minor:{director:'contract-mark',motif:'thread',style:'surgery',motion:'channel',duration:2300,timing:[400,1300,600],hitTimes:[1450],targetMode:'enemy',targetCount:1,targetSelection:'highestAttack',
        shots:shots([[0,400,'指叩椅影','指尖轻叩，脚边椅影绽开暗金细纹，纸纤维沿边缘显出。'],[400,900,'契点加注','加注时一枚契约圆印裂为金流，影纹变粗；基础版仅保持细纹。'],[900,1400,'约印沿地爬行','纹路沿地面爬到目标手腕，旧约印先碎再凝新印。'],[1400,1800,'暗金短斩','约印脉动，短促金色斩面压中主目标，留出人物轮廓。'],[1800,2300,'心意送偏','成功预演中紫金螺旋旋转，肩手错拍；约印清楚留在头顶。']]),
        variants:variants(['basic','基础 · 暗金约印',{flags:{wager:false,control:true}}],['wager','加注 · 消耗 1 契约',{flags:{wager:true,control:true}}]),
        events:[event(1100,'mark','约印'),event(1450,'impact','暗金短斩'),event(1850,'control','混乱')],boundary:'加注只强化一次混乱判定，不重复斩击；同场约印最多一人，新印替换旧印。控制保护或抵抗不清除约印；无效阻止约印、伤害和控制且不返契约。'},
      ultimate:{director:'contract-edict',motif:'thread',style:'surgery',motion:'channel',duration:3600,timing:[600,1500,1500],hitTimes:[1800,2400],targetMode:'column',targetCount:2,targetSelection:'highestAttack',
        shots:shots([cut('墨黑背景铺开暗金纸页，朱红印泥在角落洇成一枚章。'),[600,1200,'掌心落令','狭长令纹从掌心落向主目标，暗金定位圈锁住同列。'],[1200,1700,'约印收紧','若有旧约印，收紧成金线并入令纹；落点从此保持不变。'],[1700,2300,'敕令重落','主目标处厚金令纹压下，地面裂纹将余波导向同列另一人。'],[2300,2900,'同列削攻','次目标只承受较轻余波与双攻下压纹，不出现混乱螺旋。'],[2900,3600,'收印裁决','主目标混乱成功或抵抗，只有原带约印时才按对应结果表现怒气方向。']]),
        variants:variants(['edict','敕令 · 无旧约印',{flags:{marked:false,control:true}}],['marked','收约印 · 混乱成功',{flags:{marked:true,control:true}}],['resisted','收约印 · 混乱抵抗',{flags:{marked:true,control:false}}]),
        events:[event(800,'lock','锁定主目标'),event(1800,'impact','敕令重击'),event(2400,'impact','同列余波','secondary')],boundary:'主次目标强度与控制不同；仅主目标判混乱，次目标只减攻。旧约印兑现成功回怒、抵抗减敌怒互斥；无旧印不出现怒气特效，无效／无敌两种结果均不产生。'}
    },
    xs082:{
      palette:['#A8442F','#F2C14E','#7A5230','#7FA65A','#F3D9D0','#8E1F2B'],material:'藤条承重、暖黄治疗、淡粉透明球壳与暗红液面；抽痛细线和沉重球体区别于攻击光弹。',
      minor:{director:'pain-extract',motif:'heal',style:'heal',motion:'channel',duration:2400,timing:[400,1100,900],hitTimes:[],targetMode:'ally',targetCount:1,targetSelection:'lowestHealth',noImpact:true,
        shots:shots([[0,400,'藤担落地','藤扁担落下，掌心悬于伤处，暖黄微光缓缓亮起。'],[400,1000,'净化抽痛','只清除优先命中的一种伤势，暗红细痛线由伤口被缓慢抽出。'],[1000,1500,'暖光回息','暖黄治疗光自下而上，肩背舒展，不震屏。'],[1500,2000,'痛线成球','半透明淡粉球壳包住暗红液体，记录量由液面高度表现。'],[2000,2400,'侧翼承载','球体飘至赭红占位环，沉重微晃，留下寿命光点。']]),
        variants:variants(['create','实际治疗 · 新球落位',{flags:{orb:'create'}}],['refill','已有痛球 · 仅液面上升',{flags:{orb:'refill'}}],['heal-only','侧翼已满 · 只治疗',{flags:{orb:'none'}}]),
        events:[event(700,'cleanse','净化一种伤势','ally'),event(1200,'heal','暖黄回息','ally'),event(1800,'summon','痛苦球','flank')],boundary:'只有实际治疗才记录痛苦；已有球只补记录，不恢复球生命、不刷新寿命。满血不抽痛、不生成球；侧翼已满只治疗。球被击碎、到期或清场都直接消散，不免费爆炸，不返治疗。'},
      ultimate:{director:'pain-charge',motif:'gravity',style:'gravity',motion:'channel',duration:2400,timing:[600,1200,600],hitTimes:[],targetMode:'self',targetCount:1,noImpact:true,
        shots:shots([cut('赭红背景中双手合拢，两道暖黄环向中心收缩。'),[600,1200,'双掌压光','空气与尘土一层层向掌心压入，圆光逐渐成形。'],[1200,1800,'悬光待发','圆光悬在胸前，蓄力圆环保持，镜头停住而不制造冲击。'],[1800,2400,'等待下一行动','光团收入掌心，蓄力标识继续保留；本次预演在等待状态结束。']]),
        variants:variants(['charge','本次行动 · 只蓄力',{flags:{charged:false},noImpact:true}],['release','下一行动 · 全体释放',{director:'pain-release',targetMode:'allEnemies',targetCount:6,noImpact:false,durationMs:2800,chargeMs:500,travelMs:1300,recoveryMs:1000,hitTimes:[650],cutin:false,flags:{charged:true},shots:shots([[0,500,'蓄环复亮','先前保留的蓄力环骤亮，圆光膨至一人高，表面现出细裂。'],[500,1100,'白环推开','圆光打开成贴地白色压力环，从近到远推过全体目标。'],[1100,1800,'冲击同落','全体目标同时后仰，赭红冲击印从中心向外扩散。'],[1800,2800,'余压平息','尘土伏倒，圆光与蓄力环完全熄灭，恢复站姿。']])}],['compress','立即压缩 · 消耗痛苦球',{director:'pain-compress',targetMode:'column',targetCount:2,noImpact:false,durationMs:3400,chargeMs:600,travelMs:1500,recoveryMs:1300,hitTimes:[1850,2650],flags:{compress:true},shots:shots([cut('掌心朝向侧翼痛苦球，球壳红边提示本次立即消耗。'),[600,1200,'拉球入掌','侧翼球体被拉回掌间，淡粉球壳挤压，暗红液体压成窄线。'],[1200,1800,'窄束贴地','沉重暗红光束沿地面推进，只通向锁定列。'],[1800,2500,'贯穿整列','列内前后目标同时受贯穿，地面留下赭红沟痕。'],[2500,3000,'痛核追加','暗红钉只钉入主目标，体量随球记录量变化。'],[3000,3400,'空掌散雾','球壳散成淡红雾，侧翼空出；不自动回球或回怒。']])}]),
        events:[event(1600,'hold','蓄力等待下一行动','caster')],boundary:'蓄力与释放属于两次实际行动，在预演中用两个独立分支查看，绝不当场免费释放。压缩分支立即消耗已有痛球，放弃全体攻击。打断仅返还一次30怒气，默认成功演出不显示返还。'}
    },
    xs040:{
      palette:['#0E1116','#9FD6E8','#0B2740','#1B3A5C','#2F6F8F','#C8DCE8','#6FC3E0'],material:'凹陷深井、黑亮暗水与冷蓝薄边；水体流动，裂震使用空气细裂，不使用爆焰。',
      minor:{director:'dark-well',motif:'water',style:'darkness',motion:'channel',duration:2600,timing:[400,1500,700],hitTimes:[1200,2250],targetMode:'enemy',targetCount:1,targetSelection:'highestAttack',
        shots:shots([[0,400,'影落深井','手向后一挽，脚下影子凹成有透视深度的黑井，井沿冷光亮起。'],[400,1000,'引力拖身','目标脚尖贴地向前拖动，留下两道短痕，衣摆同向拉紧。'],[1000,1500,'先剥后击','剥落一枚可驱散增益，再让暗水青短击落在胸前。'],[1500,2100,'暗水接触','冷边黑线缠住腕踝，只有异能部分显灰，连接继续悬在两端。'],[2100,2600,'吞纳或解放','吞纳保留身侧墨蓝水珠；解放仅一半水珠沿线涌向同一目标。']]),
        variants:variants(['absorb','吞纳 · 保留暗储',{hitTimes:[1200],flags:{release:false,connected:true}}],['release','解放 · 一半暗储入线',{flags:{release:true,connected:true}}]),
        events:[event(1050,'dispel','先剥一枚增益'),event(1200,'impact','暗水短击'),event(1750,'link','接触连接')],boundary:'先判技能无效，再驱散、伤害、建立连接；无敌挡住伤害便不连线。连接只压制异能，武器、体术、意志与独立召唤物保留。解放追加不回生暗储；旧连接先断再建新线。'},
      ultimate:{director:'dark-fracture',motif:'quake',style:'quake',motion:'channel',duration:3800,timing:[600,1500,1700],hitTimes:[1900],targetMode:'allEnemies',targetCount:6,
        shots:shots([cut('井底黑背景中冷蓝水纹沿边缘浮起，掌心水滴保持微光。'),[600,1200,'握住黑点','一只手握住黑亮水点，另一只手缓慢向前推。'],[1200,1800,'裂浪掠阵','透明裂浪贴地推进，冷灰白细裂在空气里先行展开。'],[1800,2400,'全阵裂盾','全体受击处出现灰白裂痕；实际有盾时才剥落蓝盾片，额外盾损不冒生命数字。'],[2400,3000,'连接重震','有连接者才被更深裂震压中，破甲纹单独出现。'],[3000,3800,'暗储抉择','保留时墨蓝珠仍在身侧；崩裂时全部水珠沿连接涌出，主次雾团大小清楚不同。']]),
        variants:variants(['retain','保留 · 无连接全阵裂浪',{flags:{collapse:false,connected:false}}],['collapse','崩裂 · 有连接主次追加',{flags:{collapse:true,connected:true},hitTimes:[1900,2500,3150,3450]}],['solo','崩裂 · 无连接只追主目标',{flags:{collapse:true,connected:false},hitTimes:[1900,3150]}]),
        events:[event(1900,'impact','全阵裂浪','targets')],boundary:'连接追加与全体重击错开；无连接不能出现65%追加、破甲或同列溅射。崩裂清空暗储，保留不消耗；两段暗储伤害不产生新暗储。额外盾损不变为生命伤害，所有段共享目标的一次技能无效。'}
    },
    xs042:{
      palette:['#D2402B','#FFE4A1','#2A211C','#2A5FC4','#B5763F','#F2F7FF'],material:'一红一蓝两张陶土泥面、长柄铲冷刃与火雷三拍；火为朱红长焰，雷为钴蓝锯齿细弧。',
      minor:{director:'kiln-chant',motif:'fire',style:'fire',motion:'cast',duration:2400,timing:[500,1200,700],hitTimes:[1150],targetMode:'column',targetCount:2,
        shots:shots([[0,500,'泥面择声','托起两张小泥面，被选中者睁眼亮边，另一张闭眼。'],[500,1100,'一窑领唱','火窑长焰贴地推进，或雷窑沿地面湿气跳跃；一次仅出现一种。'],[1100,1700,'同列落点','选中一列同时受火击或电弧，其他列保持安静。'],[1700,2000,'元素留痕','火窑留下焦痕小火星；雷窑留下蓝白细电弧。'],[2000,2400,'泥面换拍','两张泥面互换位置并闭眼，返怒只在确实触发时额外表现。']]),
        variants:variants(['fire','火窑 · 朱红长焰',{flags:{element:'fire'}}],['thunder','雷窑 · 钴蓝跳弧',{motif:'lightning',flags:{element:'thunder'},palette:['#2A5FC4','#F2F7FF','#2A211C','#D2402B','#B5763F']}]),
        events:[event(1150,'impact','单元素列击','targets'),event(1750,'status','元素留痕','targets')],boundary:'一次只使用火窑或雷窑，绝不同时喷火放雷。初次、同元素、全被挡、回合已返怒均无返怒点；切换泥面本身不代表获得怒气。'},
      ultimate:{director:'kiln-concerto',motif:'lightning',style:'lightning',motion:'slash',duration:3800,timing:[600,1500,1700],hitTimes:[1400,2050,2800],targetMode:'column',targetCount:2,
        shots:shots([cut('陶土暗褐背景，红蓝窑口分居两侧，长柄铲横过前景。'),[600,1000,'三拍定列','白红蓝三个落点先点亮，锁定列后保持不动。'],[1000,1200,'一息重唱','若强化，白色气团带淡橘边飞入唯一选中落点，其余两点不变化。'],[1200,1800,'第一拍 · 斩','冷白铲弧切过整列，短斩清楚可数。'],[1800,2500,'第二拍 · 焰','朱红泥面吐出地面长焰，已有灼烧者才额外焰爆。'],[2500,3200,'第三拍 · 雷','钴蓝泥面放出最重雷柱；传导只沿已有感电目标。'],[3200,3800,'三色陶印','三色痕迹落成薄陶印，收铲闭眼，余韵退去。']]),
        variants:variants(['plain','三拍 · 不消耗气息',{flags:{encore:''}}],['slash','重唱斩 · 强化第一拍',{flags:{encore:'slash'}}],['fire','重唱火 · 强化第二拍',{flags:{encore:'fire'}}],['thunder','重唱雷 · 强化第三拍',{flags:{encore:'thunder'}}]),
        events:[event(1400,'impact','斩','targets'),event(2050,'impact','焰','targets'),event(2800,'impact','雷','targets')],boundary:'斩、焰、雷明确三拍递增。重唱仅放大选中的一段，不多打一拍、不新增状态或传导；气息用白气淡橘边，避免误读成返怒。后续攻击不换列，高星扩面不默认启用。'}
    },
    xs137:{
      palette:['#EAF6FF','#CFEFFF','#2F6E9E','#7CC4E8','#E6DCC8','#2B3440'],material:'缺口不同的象牙骨梳、细白与冰蓝两层霜、通透切面冰壳；霜页从脚踝到头顶合拢，保留角色可见。',
      minor:{director:'frost-comb',motif:'ice',style:'ice',motion:'slash',duration:2600,timing:[500,1200,900],hitTimes:[850],targetMode:'row',targetCount:3,row:'front',
        shots:shots([[0,500,'双梳逆掠','缺口不同的双梳逆向掠过湿气，一路细白、一路冰蓝。'],[500,1100,'霜扇铺前排','双层霜扇依次覆盖前排，前排受击同时发生。'],[1100,1700,'两花记寒','每人依次绽开两朵小霜花；潮湿示例另由水痕冻出第三朵。'],[1700,2200,'三层成壳','只有满三层者才合拢透明冰壳；抵抗示例冰壳散碎且霜花同样清空。'],[2200,2600,'霜屑清落','双梳收回，保留本情形的霜花或冰壳，不无条件冻结。']]),
        variants:variants(['chill','干燥目标 · 两层寒意',{flags:{frostOutcome:'chill',wet:false}}],['freeze','潮湿示例 · 三层冻结',{flags:{frostOutcome:'freeze',wet:true}}],['resist','潮湿示例 · 冻结抵抗',{flags:{frostOutcome:'resist',wet:true}}]),
        events:[event(850,'impact','前排霜扇','targets'),event(1450,'status','寒意霜花','targets')],boundary:'干燥零层目标只加两层寒意，不凭空冻结。冻结判定消耗三层，抵抗也不返还；已冰冻目标不再加寒意，只按规则减怒。层数小花与大面积装饰霜页不能混用。'},
      ultimate:{director:'frost-pages',motif:'ice',style:'ice',motion:'channel',duration:3600,timing:[600,1500,1500],hitTimes:[1850,2450],targetMode:'column',targetCount:2,targetSelection:'highestAttack',
        shots:shots([cut('霜蓝背景的三层薄霜像书页边缘缓缓合拢，双梳保持平静。'),[600,1100,'冰圈锁敌','主目标脚下出现大定位圈，同列次目标圈更淡更小。'],[1100,1700,'前两页合拢','白霜自脚踝铺起，冰蓝第二页到腰部，两次短促结晶清楚分开。'],[1700,2300,'第三页压封','透明上盖由头顶压下与主伤害同步，按当前情形合壳或阻断。'],[2300,3000,'寒光给同列','较轻寒光扫向次目标，只出现寒意小花，不额外合壳。'],[3000,3600,'收梳留冰','收梳不补刀，成功冰壳完整留场，光泽缓慢游走。']]),
        variants:variants(['freeze','冻结成功 · 完整留冰',{flags:{frostOutcome:'freeze'}}],['protected','控制保护 · 只留寒意',{flags:{frostOutcome:'protected'}}],['frozen','原已冰冻 · 压低怒气',{flags:{frostOutcome:'frozen'}}]),
        events:[event(1850,'impact','霜页封步'),event(2450,'impact','同列寒光','secondary')],boundary:'三页霜是演出层次，非三层寒意。主目标成功冻结后不自动破冰；控制保护只留寒意，原已冻结只减怒不延长。次目标只受较轻伤害与寒意，不能复制主目标冰壳。'}
    },
    xs049:{
      palette:['#5B6068','#DCE8FF','#141A2E','#B79A55','#3E6FD0','#33363D'],material:'铅灰硬边斜坡、暗金几何网格与倒悬星环；所有碎石同向偏斜，下压方向统一。',
      minor:{director:'gravity-tilt',motif:'gravity',style:'gravity',motion:'channel',duration:2500,timing:[500,1200,800],hitTimes:[1250],targetMode:'column',targetCount:2,
        shots:shots([[0,500,'铅坠横起','暗金链将铅坠从竖直拉到横向，星蓝微点沿链爬行。'],[500,1100,'列地成坡','只在目标列铺出暗金网格斜坡，尘石衣摆统一向低端偏移。'],[1100,1700,'横重压身','横向重量压中前后两人，椭圆压痕同向下陷。'],[1700,2200,'主目标缚腿','两人都留重压纹；只有主目标出现绕躯干腿部的铅灰绳，手臂保持能动。'],[2200,2500,'铅坠垂回','坡面渐平，主次标记清楚保留，镜头轻拉回。']]),
        variants:variants(['plain','初次重压 · 主目标捆绑',{flags:{weighted:false}}],['weighted','已有重压 · 额外压怒',{flags:{weighted:true}}]),
        events:[event(1250,'impact','横向重压','targets'),event(1800,'control','主目标捆绑')],boundary:'重压与捆绑是独立状态，次目标不复制捆绑或压怒。额外减怒只在主目标命中前已有重压时发生，不能用本次新重压触发。当轮行动顺序不重排。'},
      ultimate:{director:'gravity-meteor',motif:'gravity',style:'gravity',motion:'channel',duration:4000,timing:[700,1500,1800],hitTimes:[2100],targetMode:'allEnemies',targetCount:6,targetSelection:'highestHealth',
        shots:shots([cut('深蓝铅灰背景上沿显出倒悬星环，暗金量重环反出星白光。'),[600,1000,'托环定阵','敌阵正上方形成星环，全体落点清楚排列，生命最高主目标圈有双痕。'],[1000,1300,'星愿入环','窗口分支支付两颗星愿，星环两端点亮两颗星；基础版无支付。'],[1300,1900,'剥开护持','可驱散增益向上被吸走，主目标最多两枚，其余最多一枚。'],[1900,2700,'沉力落下','铅灰星蓝重力柱垂直压入敌阵，碎石下沉，已有重压者才压出灰金点。'],[2700,3300,'压痕回落','暗金星环压痕缓慢冷却，尘雾贴地散开。'],[3300,4000,'星环留窗','基础版星环散碎；窗口版缩至施法者头顶，两颗亮星保留而不立即坠落。']]),
        variants:variants(['meteor','基础陨石 · 不花星愿',{flags:{window:false}}],['window','支付 2 星愿 · 保留回响窗口',{flags:{window:true}}]),
        events:[event(1500,'dispel','先剥护持','targets'),event(2100,'impact','沉力落阵','targets')],boundary:'流星窗口只开启并留下剩余次数，不在必杀结尾自动触发两颗流星。后续自然到期或持有者阵亡才触发；驱散、覆盖、压制清场不触发，不补次数。为保持4.0秒，窗口支付融入原有插入段。'}
    },
    xs141:{
      palette:['#EFE6D2','#FFFFFF','#3A332C','#B08A3E','#8C8378','#6B4E34','#E9C98A'],material:'象牙白细丝、黄铜棘轮线轴、旧木台板；伤害依靠收紧勒切，整幅帷幕由可辨认的独立细线构成。',
      minor:{director:'thread-knot',motif:'thread',style:'surgery',motion:'channel',duration:2400,timing:[500,1000,900],hitTimes:[1150],targetMode:'enemy',targetCount:1,targetSelection:'highestAttack',
        shots:shots([[0,500,'小指勾线','小指带动黄铜线轴，细白丝在指尖绷出窄亮边。'],[500,1000,'影中起扣','白丝从目标脚下影子生长，缠腕、肘、膝，环形线标在头顶成形。'],[1000,1500,'细刃收紧','线刃短促横切，身体留下细白勒痕，避免大片闪光。'],[1500,2100,'动作送偏','成功时肩肘膝被木偶线错拍拉起；抵抗时线滑落，才出现减攻纹。'],[2100,2400,'收丝留标','白丝收回影子，线标清楚保留，线轴停止转动。']]),
        variants:variants(['control','混乱成功 · 提线错步',{flags:{control:true}}],['resisted','混乱抵抗 · 失败减攻',{flags:{control:false}}]),
        events:[event(850,'mark','线标'),event(1150,'impact','收线短刃'),event(1650,'control','混乱或抵抗补偿')],boundary:'成功混乱不同时显示减攻；抵抗或控制保护失败才减攻。已有混乱不延长且不额外补偿。线标最多两人，新标替换最早旧标。'},
      ultimate:{director:'thread-curtain',motif:'thread',style:'surgery',motion:'channel',duration:3800,timing:[600,1500,1700],hitTimes:[1650,2250],targetMode:'row',targetCount:3,row:'back',
        shots:shots([cut('暖灰背景下沿升起旧木台板，密密白丝垂在板下，腕边线轴微转。'),[600,1000,'白丝拔起','后排脚下白丝从细孔向上竖起成帘，有线标者以淡杏细线连向帘面。'],[1000,1400,'线轴并幕','支付的线轴碎成白丝并幕，只有成功接触的线标目标才被挑走一枚增益。'],[1400,2100,'逆卷切排','整幅帷幕从地面向前向上翻卷，后排同一拍受细线切割。'],[2100,2700,'线标勒深','有标目标各追加一次更深勒痕，线标开始松散。'],[2700,3200,'主目标兑轴','每个已付线轴只给主目标追加一道黄铜细刃，依次可数。'],[3200,3800,'白屑收幕','命中的线标松为白屑，帷幕落回台板，没有线轴飞回。']]),
        variants:variants(['retain','保留线轴 · 象牙白幕',{flags:{spools:0,marked:true}}],['one','收紧 1 线轴 · 主目标一刃',{flags:{spools:1,marked:true},hitTimes:[1650,2250,2820]}],['two','收紧 2 线轴 · 主目标两刃',{flags:{spools:2,marked:true},hitTimes:[1650,2250,2800,3080]}]),
        events:[event(1650,'impact','后排白幕','targets'),event(2250,'mark-consume','已命中的线标兑现','marked')],boundary:'无后排才落前排，有后排但无敌不能换排。预演选择“有线标”场景；标记附加只对有标者。未命中的标记保留，已兑现标记消散为白屑不返轴；线轴额外刃只落主目标。'}
    },
    xs052:{
      palette:['#7FD9C4','#F4F7F0','#2C4A4A','#F2A65A','#4E7C8A','#CFF3EA'],material:'青白软布状凉火、薄雾凤翼、少量暖橘羽尖；不出现橘红火焰、火星、热浪或攻击性灼烧。',
      minor:{director:'cool-heal',motif:'heal',style:'heal',motion:'channel',duration:2300,timing:[500,1200,600],hitTimes:[],targetMode:'ally',targetCount:1,targetSelection:'lowestHealth',noImpact:true,
        shots:shots([[0,500,'掌托凉火','掌心亮起平铺青焰，伤处灰青斑清楚可见，足够体力时熄灭一格青焰点。'],[500,1100,'软焰熨伤','青白火像软布抹过伤处，体力足够才净化一个选中伤势。'],[1100,1700,'贴肤回息','治疗光从伤口向四周水纹般流动，不向天空冲起、不震屏。'],[1700,2100,'余温伏身','足够体力时留下极淡青白呼吸光和两格行动点；低体力仅浅光散去。'],[2100,2300,'掌火收息','掌心凉火退回，友方保持放松姿势。']]),
        variants:variants(['heal','急救 · 净化与凉火余温',{flags:{stamina:1}}],['low','体力为零 · 微光治疗',{flags:{stamina:0}}]),
        events:[event(1200,'heal','贴肤治疗','ally')],boundary:'零体力只有较弱治疗，无净化、无余温、不显示资源消耗。凉火不能点燃敌人或引爆毒火，余温由后续周期伤害触发并移除，不在施放时提前消耗。'},
      ultimate:{director:'cool-wing',motif:'wind',style:'beam',motion:'dance',duration:3600,timing:[600,1500,1500],hitTimes:[1750],targetMode:'enemy',targetCount:1,targetSelection:'diagonal',secondaryTargetMode:'ally',secondaryTargetCount:1,secondaryRow:null,secondaryRelation:null,secondaryKind:'support',
        shots:shots([cut('浅青柔白背景中长羽虚影漂浮，羽尖一点暖橘，背后出现薄雾翼影。'),[600,1100,'长翼定位','两扇青焰长翼展开，对角目标出现青白定位圈；体力按分支熄灭。'],[1100,1600,'青尾掠地','施法者沿对角掠出，青白焰尾贴地留痕。'],[1600,2200,'一记短踢','短促白弧从下向上扫过目标，护航版弧细、力量更轻。'],[2200,3000,'追炎或护航','追炎由翼尖送一点光至一人；护航由长翼铺青白幕覆盖友方前排；缺体力不治疗。'],[3000,3600,'羽雾散净','羽片向上散成青白屑，站稳收翼，不留下实体彩翼。']]),
        variants:variants(['chase','追炎 · 一点凉火追一人',{flags:{stamina:1},secondaryTargetMode:'ally',secondaryTargetCount:1,secondaryRow:null}],['escort','护航 · 凉火薄幕护前排',{flags:{stamina:2},secondaryTargetMode:'team',secondaryTargetCount:3,secondaryRow:'front'}],['basic','体力不足 · 仅基础踢击',{flags:{stamina:0},secondaryTargetMode:null,secondaryTargetCount:0,secondaryRow:null}]),
        events:[event(1750,'impact','凤凰踢击'),event(2450,'heal','后段分支治疗','allies')],boundary:'先踢后治，敌人受击与友方治疗分别选目标；追炎一人且无余温，护航前排且有余温。体力不足仅踢击。敌方无效不自动取消独立友方治疗；压制下不能变形。'}
    },
    xs121:{
      palette:['#7A828C','#E8EEF5','#2B2F36','#A5472F','#D9483B','#3A8DE0','#FF7A3D','#B9C2CC'],material:'垫圈、铁拳、分片炮架与橘红炮膛；红蓝仅用于小面积磁极，银白用于穿甲尖芯。',
      minor:{director:'magnet-collect',motif:'metal',style:'impact',motion:'thrust',duration:2400,timing:[500,1200,700],hitTimes:[850],targetMode:'row',targetCount:3,row:'front',
        shots:shots([[0,500,'碎铁咬拳','甲板缝垫圈立起，顺指节咬合成厚重铁拳，磁蓝点只在关节闪。'],[500,1100,'铁拳横扫','钢灰拳弧横扫前排，各落点出现短促金属震动。'],[1100,1700,'盾片分火','仅实际命中盾的示例才让盾片分出橘红战意火花，无盾不造火花。'],[1700,2100,'碎铁成块','本体命中示例让冷银碎铁聚为一块，左侧金属与右侧战意分开放置。'],[2100,2400,'铁拳解扣','铁拳散为垫圈归入甲板，保留此次实际获得的资源。']]),
        variants:variants(['collect','收集 · 铁拳扫前排',{flags:{assign:false,shieldHit:false,bodyHit:true}}],['assign','赋予 · 同列 N/S 磁极',{director:'magnet-assign',targetMode:'column',targetCount:2,row:null,hitTimes:[1100,1280],flags:{assign:true},shots:shots([[0,500,'支付金属','磁械掌托起一块冷银金属，一格金属熄灭。'],[500,1000,'一块分两极','金属飞向锁定列上方，分成红蓝两块，对准前后排。'],[1000,1600,'两端落标','红块落前排、蓝块落后排，分别形成小面积 N/S 标记。'],[1600,2100,'双极牵弧','两端都有效且存活才牵出红蓝渐变细弧，行动点各自显示。'],[2100,2400,'磁臂归位','磁力弧线保持，不预设拉扯；不返金属、不获得战意。']])}]),
        events:[event(850,'impact','铁拳扫排','targets')],boundary:'收集只有命中护盾才有战意火花，命中本体才收金属。赋予时两人均有效才能连线；只有一人时完整铁块打单体，不出现N/S标记或连接且不退款。赋予不会顺便收集。'},
      ultimate:{director:'magnet-cannon',motif:'metal',style:'impact',motion:'thrust',duration:3800,timing:[600,1500,1700],hitTimes:[2050],targetMode:'column',targetCount:2,
        shots:shots([cut('钢灰机油黑背景，碎铁沿磁械掌咬成炮架，齿轮在下沿缓慢转动。'),[600,1000,'双圈锁列','同列两个橘红落点锁住，主目标圈更大，路径不再变化。'],[1000,1500,'战意入膛','足够战意时两点橘火压入膛内、图标先熄；不足时只亮暗橙细光。'],[1500,1900,'银芯装填','选择炮芯时两块冷银金属入膛压成尖芯，基础炮不显示装填。'],[1900,2500,'沿列轰出','炮管喷橘红长束，整列落点同时承压，炮架明显后坐。'],[2500,3000,'主位穿芯','炮芯分支只在主目标留银白贯入点，另一人没有穿孔。'],[3000,3500,'靴跟拖痕','靴跟向后擦出长痕，炮管吐白气，显示速度代价。'],[3500,3800,'炮架散铁','垫圈解扣，资源保持消耗后的状态。']]),
        variants:variants(['base','战意不足 · 低压炮',{flags:{charged:false,core:false}}],['charged','支付 2 战意 · 强炮',{flags:{charged:true,core:false}}],['core','强炮与银芯 · 主目标穿防',{flags:{charged:true,core:true}}]),
        events:[event(2050,'impact','整列炮击','targets'),event(3100,'cost','后坐力减速','caster')],boundary:'穿防炮芯是主目标本次伤害修正，银白尖芯只是视觉强调，不能多制造一段伤害。炮芯与11星双发互斥，本轮不启用高星双发。资源先熄再开炮，后坐力即使攻击被挡也发生。'}
    },
    xs123:{
      palette:['#F3E9D2','#E8C98A','#8A5A3A','#C23B2B','#BFD3CF','#E5B85C'],material:'厚实米白糯团、黏性拉丝、糯米肌理与方形糕印；朱红只用于印，蜜金只用于付费加压边缘。',
      minor:{director:'rice-wall',motif:'shield',style:'shield',motion:'thrust',duration:2400,timing:[500,1000,900],hitTimes:[1100],targetMode:'enemy',targetCount:1,targetSelection:'highestAttack',secondaryTargetMode:'self',secondaryKind:'support',
        shots:shots([[0,500,'糯壁铺肩','肩臂展成厚米白糯壁，暖黄细边显出；付费保护时冷静珠先碎。'],[500,1000,'黏团回弹','糯壁收拢拉长，米白黏丝沿地面朝主目标弹出。'],[1000,1500,'软中沉击','圆厚糯团压中目标后缓慢回弹，米粉气环贴地扩开，不出金属火花。'],[1500,2100,'糯壁回护','保护分支在身前叠起米白半透明墙，糯米纹清晰、两格行动点保留。'],[2100,2400,'收臂留墙','手臂复位，付费护墙悬在身前，纯攻击版不凭空生成护墙。']]),
        variants:variants(['guard','支付 1 冷静 · 攻击并护壁',{flags:{guard:true}}],['attack','保留冷静 · 仅糯团迎击',{flags:{guard:false},secondaryTargetMode:null}]),
        events:[event(1100,'impact','糯团迎击'),event(1800,'shield','付费护壁','caster')],boundary:'自身护壁不依赖敌方是否命中；只有支付冷静才建立新保护。破绽要等敌方主动技能消耗护壁才产生，不在本次施放结尾凭空送印；到期、驱散或覆盖不送破绽。'},
      ultimate:{director:'rice-press',motif:'quake',style:'impact',motion:'hammer',duration:3600,timing:[600,1500,1500],hitTimes:[1950],targetMode:'enemy',targetCount:1,targetSelection:'diagonal',
        shots:shots([cut('米白焦糖渐变，四角淡朱红糕印压住画面，半透明糯臂向前伸。'),[600,1000,'方印锁对角','固定对角出现朱红方形落点；已有捆绑才出现黏丝，已有破绽才亮小印。'],[1000,1300,'冷静加压','加压分支淡青灰冷静珠碎裂，糯臂表面浮起蜜金窄边。'],[1300,1800,'糯臂黏地','厚糯臂沿对角贴地伸长，拖出米白黏痕，末端黏住落点。'],[1800,2400,'厚糕压折','臂段向下压折成厚方印，先慢后快沉落，米粉向四边推出。'],[2400,2900,'捆绑兑现','仅已有捆绑者再受朱红边纹压击，原捆绑寸寸断裂。'],[2900,3200,'破绽补压','仅有可兑现破绽者再受小糕印，原破绽印散成朱红屑。'],[3200,3600,'收臂余压','糕印淡去，方形压痕留一拍，冷静消耗不自动返还。']]),
        variants:variants(['plain','基础压糕 · 无追加',{flags:{press:false,bound:false,breach:false}}],['press','消耗冷静 · 蜜金加压',{flags:{press:true,bound:false,breach:false}}],['bound','已有捆绑 · 压断追加',{flags:{press:false,bound:true,breach:false},hitTimes:[1950,2550]}],['breach','已有破绽 · 小糕印补压',{flags:{press:false,bound:false,breach:true},hitTimes:[1950,3000]}],['combined','加压＋捆绑＋破绽 · 三段兑现',{flags:{press:true,bound:true,breach:true},hitTimes:[1950,2550,3000]}]),
        events:[event(1950,'impact','压糕主击')],boundary:'主击、捆绑追加、破绽追加依次独立，只在预设条件存在时出现；两种追加各一次。无效／无敌时整次攻击被挡，捆绑不解除、破绽不消耗。文档的击杀返冷静待确认，现卡未明确承诺，预演不画返还；固定对角为空不改打旁人。'}
    }
  };

  function layer(phase,shape,anchor,color,extra={}) {
    return {phase,shape,anchor,color,radius:.5,life:.3,delay:0,offsetX:0,offsetY:0,angle:0,squash:1,x:.5,y:.5,branches:6,...extra};
  }
  function recipeFor(skill,spec,palette) {
    // Cinematic renderer supplies the recognisable forms. These editable layers are
    // intentionally restrained accents, preserving the existing export schema.
    const ultimate=skill.type==='必杀';
    const [chargeMs,travelMs,rawRecovery]=spec.timing;
    const recoveryMs=Math.min(1800,rawRecovery);
    const [main,light,dark]=palette;
    const accent=palette[3]||main;
    const field={space:'portal',thread:'crosscut',ice:'icefield',gravity:'gravity',metal:'crystal',heal:'scan',shield:'dome',water:'vortex',fire:'wave',lightning:'crosscut',quake:'fissure',wind:'wave',ink:'eclipse'}[spec.motif]||'ring';
    const hit=spec.noImpact?'ring':{ice:'crystal',metal:'crosscut',thread:'slash',gravity:'gravity',fire:'flare',lightning:'crosscut',quake:'fissure',shield:'wave',ink:'slash'}[spec.motif]||'wave';
    const layers=[
      layer('charge','seal','caster',dark,{radius:.6,squash:.22,offsetY:.6,life:chargeMs/1000}),
      layer('charge',field,'caster',main,{radius:.36,life:.3,delay:80,squash:.6,offsetY:-.2}),
      layer('charge','scan','caster',light,{radius:.2,life:.2,delay:Math.max(0,chargeMs-220),offsetY:-.22,branches:3}),
      layer('release',field,'stage',main,{radius:.7,life:.45,x:.52,y:.7,squash:.25}),
      layer('release','wave','caster',accent,{radius:.35,life:.35,squash:.4}),
      layer('release','ring','stage',dark,{radius:.8,life:.5,delay:180,x:.58,y:.74,squash:.18}),
      layer('hit',hit,'targets',main,{radius:ultimate?.62:.42,life:.3}),
      layer('hit','scan','targets',light,{radius:.2,life:.16,delay:35,squash:.5,branches:3}),
      layer('hit',field,'targets',accent,{radius:.48,life:.35,delay:100,offsetY:.6,squash:.25}),
      layer('recover','ring','targets',dark,{radius:.55,life:.35,squash:.24,offsetY:.65}),
      layer('recover','scan','caster',main,{radius:.24,life:.3,delay:80,squash:.3,offsetY:.6}),
      layer('recover',field,'stage',dark,{radius:.65,life:.4,delay:100,x:.62,y:.73,squash:.2})
    ];
    return {style:spec.style,colors:[main,light],label:skill.name,subtitle:`二次优化 · ${spec.shots[1]?.label||spec.shots[0].label}`,
      tuning:{chargeMs,travelMs,recoveryMs,scale:ultimate?1.15:1,particleScale:ultimate?1.1:.8,lunge:spec.noImpact?.2:spec.motion==='thrust'?1.05:spec.motion==='hammer'?.85:.45,shake:spec.noImpact?0:ultimate?.72:.3,flash:spec.noImpact?.08:ultimate?.32:.18,cutin:ultimate},layers};
  }
  function sequenceFor(card,skill,spec,material) {
    const imagePolicy=card.id==='xs078'?'场景、道具、主体、接触、余韵与状态分别分层，不限制为两张贴片。':'只为清单内核心形体与材质制图；人物复用现有立绘，图标、轨迹、光圈、粒子与动作变化由程序完成，不按每个分镜额外要图。';
    const timeline=spec.shots.map(shot=>`${(shot.start/1000).toFixed(2)}–${(shot.end/1000).toFixed(2)} 秒｜${shot.label}：${shot.caption}`).join('\n');
    const branches=spec.variants.map(v=>`${v.label}${v.director&&v.director!==spec.director?'（独立动作）':''}${v.shots?'；分镜：'+v.shots.map(s=>`${s.start/1000}–${s.end/1000}s ${s.label}：${s.caption}`).join('；'):''}`).join('\n');
    return `二次制作依据：11人特效优化.md；宗拾夜参考 1795915032440.mp4 的白线、梦印、实体兽形、雾层与低机位因果。\n角色材质：${material}\n主分镜：\n${timeline}\n互斥预演分支：\n${branches}\n演出边界：${spec.boundary}\n${commonBoundary}\n技能原始规则（不被分镜覆盖）：${skill.text||skill.desc||''}\n${card.assetRequirementsRetired?`素材与验收：content/cards/${card.id}/effects/acceptance.md。需求目录已删除，素材分工保存在 asset-plan.json。`:`逐图需求目录：content/cards/${card.id}/assets/fx/requirements/。每张图片独立制作，${imagePolicy}` }`;
  }
  function eventsFor(spec,variant) {
    if(variant.events)return clone(variant.events);
    const director=variant.director||spec.director,flags=variant.flags||{};
    let events=clone(spec.events||[]);
    if(variant.hitTimes) {
      const old=events.filter(e=>e.kind==='impact');
      events=events.filter(e=>e.kind!=='impact');
      events.push(...variant.hitTimes.map((at,i)=>event(at,'impact',old[i]?.label||'分支落点',old[i]?.target||(i?'primary':'targets'))));
    }
    if(director==='pain-release'||director==='pain-compress')events=events.filter(e=>e.kind!=='hold');
    if(flags.orb==='none')events=events.filter(e=>e.kind!=='summon');
    if(flags.orb==='refill')events=events.map(e=>e.kind==='summon'?{...e,kind:'refill',label:'旧球记录量补充'}:e);
    if(flags.stamina===0)events=events.filter(e=>e.kind!=='heal'||director==='cool-heal');
    if(flags.guard===false)events=events.filter(e=>e.kind!=='shield');
    if(director==='magnet-assign')events=[event(300,'consume','1 块金属','caster'),event(1100,'impact','磁极前端','primary'),event(1280,'impact','磁极后端','secondary'),event(1750,'conditional-link','双端有效才建立磁极连接','column')];
    return events.sort((a,b)=>a.at-b.at);
  }
  function apply(designs,cards,listSkills) {
    for(const card of cards) {
      const entry=definitions[card.id],design=designs[card.id];
      if(!entry||!design)continue;
      design.revision=2;
      design.sourceReference='11人特效优化.md';
      design.videoReference=card.id==='xs078'?'1795915032440.mp4':null;
      design.imageRequirementsPath=card.assetRequirementsRetired?`content/cards/${card.id}/effects/acceptance.md`:`content/cards/${card.id}/assets/fx/requirements/`;
      for(const skill of listSkills(card)) {
        if(skill.key==='normal'||skill.type==='被动')continue;
        const spec=skill.type==='必杀'?entry.ultimate:entry.minor;
        const base=design.profiles[skill.key]||{};
        const variantMap=Object.fromEntries(spec.variants.map(({key,label,...values})=>[key,{...clone(values),events:eventsFor(spec,values)}]));
        const defaults=variantMap[spec.variants[0].key];
        const sequence=sequenceFor(card,skill,spec,entry.material);
        const [chargeMs,travelMs]=spec.timing;
        const profile={...base,cinematic:'eleven',director:spec.director,revision:2,motif:spec.motif,style:spec.style,motifLabel:entry.material.split('、')[0],palette:[...entry.palette],motion:spec.motion,
          targetMode:spec.targetMode,targetCount:spec.targetCount,row:spec.row||null,targetSelection:spec.targetSelection||'default',targetRelation:null,
          secondaryTargetMode:spec.secondaryTargetMode||null,secondaryKind:spec.secondaryKind||'support',secondaryTargetCount:spec.secondaryTargetCount||1,secondaryRow:spec.secondaryRow||null,secondaryRelation:spec.secondaryRelation||null,
          summon:!!spec.summon,noImpact:!!spec.noImpact,ultimate:skill.type==='必杀',ordinary:false,
          durationMs:spec.duration,chargeMs,travelMs,recoveryMs:spec.duration-chargeMs-travelMs,shots:clone(spec.shots),hitTimes:[...spec.hitTimes],events:clone(spec.events||[]),
          atlasVisual:skill.visual||'',visual:entry.material,sequence,boundary:spec.boundary,flags:{},...defaults,variants:variantMap};
        // Explicit scenarios are merged from these defaults by the preview runtime.
        design.profiles[skill.key]=profile;
        design.recipes[skill.key]=recipeFor(skill,spec,entry.palette);
        design.sequences[skill.key]=sequence;
        design.variants[skill.key]=spec.variants.map(({key,label})=>({key,label}));
      }
    }
    return designs;
  }
  const api=Object.freeze({apply,definitions,commonBoundary});
  root.FrostElevenDesigns=api;
  if(root.FrostCardDesigns&&typeof GIRLS !== "undefined"&&root.FrostFxSkills)apply(root.FrostCardDesigns,GIRLS,root.FrostFxSkills.list);
  if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
