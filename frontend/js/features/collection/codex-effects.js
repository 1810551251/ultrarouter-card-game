/* The atlas supplies a training formation. BattleMotion owns the entire cast. */
(function (root) {
  "use strict";
  let active = null;

  function addUnit(battle, side, slot, x, y, height, card) {
    const unit = { uid: side + slot, side, slot, alive: true };
    if (card) Object.assign(unit, {
      girl: card, girlId: card.id, name: card.name, img: card.battleImg || card.img,
      elem: card.elem, atkType: card.atkType,
    });
    const button = document.createElement("div");
    button.className = "cx-preview-unit";
    Object.assign(button.style, {left: x + "%", top: y + "%", height: height + "%", zIndex: String(4 + slot % 3)});
    const body = document.createElement("div"), image = document.createElement("img");
    body.className = "u-body";
    image.src = unit.img || "content/shared/training-dummy.svg";
    image.alt = card?.name || (side === "ally" ? "友方木桩" : "目标木桩");
    body.append(image);
    button.append(body);
    battle.scene.querySelector("[data-battle-stage]").append(button);
    battle.nodes.set(unit.uid, {button});
    battle.units.set(unit.uid, unit);
    (side === "ally" ? battle.allies : battle.enemies).push(unit);
    return unit;
  }

  function formation(battle, card, profile) {
    const {targetMode, targetCount, row, targetRelation, targetSelection} = profile;
    const party = [targetMode, profile.secondaryTargetMode].some(mode => mode === "team" || mode === "ally");
    const caster = party ? addUnit(battle, "ally", 2, 34, 78, 30, card) : addUnit(battle, "ally", 2, 22, 76, 40, card);
    const full = targetMode === "column" || targetMode === "allEnemies" || row === "back" || targetSelection === "diagonal";
    for (let slot = 0; slot < 6; slot++) {
      const back = slot >= 3, lane = slot % 3;
      if (party && slot !== caster.slot) {
        addUnit(battle, "ally", slot, (back ? 10 : 31) + lane * 2.5, (back ? 51 : 54) + lane * 12, back ? 21 : 23);
      }
      if (full || !back) {
        // Keep the three practice targets apart, preserving slot order for row and column skills.
        const x = full ? 51 + lane * 15 + (back ? 7 : 0) : 53 + lane * 17;
        const y = full ? (back ? 55 : 80) : 79 - lane * 4;
        addUnit(battle, "enemy", slot, x, y, full ? (back ? 23 : 26) : 31 - lane * 2);
      }
    }
    const inRow = unit => !row || (unit.slot >= 3) === (row === "back");
    const diagonal = 3 + (2 - caster.slot % 3);
    let targets;
    if (targetMode === "self") targets = [caster];
    else if (targetMode === "team" || targetMode === "ally") {
      const count = targetMode === "ally" ? Math.max(1, Math.min(2, targetCount || 1)) : targetCount || 6;
      targets = battle.allies.filter(unit => {
        if (targetMode === "team") {
          if (row) return inRow(unit);
          if (unit === caster || count !== 2) return true;
        } else if (unit === caster) return false;
        if (targetRelation === "sameColumn") return unit.slot % 3 === caster.slot % 3;
        if (targetRelation === "diagonal") return unit.slot === diagonal;
        return true;
      }).slice(0, count);
    } else if (targetMode === "allEnemies") targets = battle.enemies;
    else if (targetMode === "column") targets = battle.enemies.filter(unit => unit.slot % 3 === 0);
    else if (targetMode === "row") targets = battle.enemies.filter(inRow);
    else if (targetSelection === "diagonal") targets = [battle.enemies[diagonal]];
    else targets = battle.enemies.filter(inRow).slice(0, targetCount || 1);
    return {caster, targets};
  }

  async function play(canvas, {card, skill, speed, caption, onEnd, onProgress}) {
    stop();
    const scene = canvas.closest(".cx-preview-stage");
    scene.querySelectorAll(".cx-preview-unit").forEach(node => node.remove());
    const battle = {preview:true, scene, speed, menuPaused:false, round:1,
      allies:[], enemies:[], nodes:new Map(), units:new Map()};
    active = battle;
    battle.playbackTime = () => root.battlePlaybackTime(battle);
    caption.textContent = "";
    try {
      const skills = root.FrostFxSkills.list(card);
      const match = skills.find(item => item.id && item.id === skill.id) || skills.find(item => item.name === skill.name);
      const key = match.key;
      const design = root.FrostCardDesigns?.[card.id];
      const sequence = root.FrostSequenceEffects.get(card.id, key);
      const variant = sequence?.variant || design?.variants?.[key]?.[0]?.key || "default";
      const base = design?.profiles?.[key];
      const profile = {...root.FrostAtlasDesigns.targets(skill), ...base, ...base?.variants?.[variant]};
      const {caster, targets} = formation(battle, card, profile);
      const times = sequence?.hitTimes || profile.hitTimes || [];
      const event = {
        kind:"action", src:caster.uid, seq:1, round:1, skill:key !== "normal", skill_key:key,
        skill_name:skill.name, variant, units:[],
        targets:targets.map(unit => {
          const hostile = unit.side !== caster.side;
          const target = {uid:unit.uid, hostile};
          if (times.length > targets.length) target.parts = times.map(() => ({hostile}));
          return target;
        }),
      };
      battle.dreamEffects = root.FrostDreamBattle.mount(battle);
      battle.specialistEffects = root.FrostSpecialistBattle.mount(battle);
      battle.vfx = root.BattleVFX.attach(battle);
      const motion = await root.BattleMotion.beginBattleAction(battle, caster, event);
      if (!motion.active) return;
      onProgress?.(.25);
      if (motion.segments) await motion.segments();
      else for (const [index, target] of event.targets.entries()) {
        if (!await motion.impact(target, index)) return;
        onProgress?.(.25 + .6 * (index + 1) / event.targets.length);
      }
      onProgress?.(.9);
      await motion.finish();
    } catch (error) {
      if (active === battle) {
        caption.textContent = "技能演示加载失败，请再次施放。";
        console.error(error);
      }
    } finally {
      if (active === battle) {
        active = null;
        root.destroyBattleEffects(battle);
        onEnd?.();
      }
    }
  }

  function stop() {
    if (!active) return;
    const battle = active;
    active = null;
    battle.abort = true;
    root.destroyBattleEffects(battle);
  }

  function togglePause() {
    if (!active) return false;
    active.playbackTime();
    active.menuPaused = !active.menuPaused;
    return active.menuPaused;
  }

  function setSpeed(speed) {
    if (!active) return;
    active.playbackTime();
    active.speed = speed;
  }

  root.CodexEffects = Object.freeze({play, stop, togglePause, setSpeed});
})(window);
