(function (root) {
  "use strict";
  const clone = value => JSON.parse(JSON.stringify(value));
  function newLayer(phase = "hit", tint = "#fff4db") {
    return {phase,shape:phase === "hit" ? "flare" : "ring",anchor:phase === "charge" ? "caster" : "targets",color:tint,
      radius:.6,life:.5,delay:0,offsetX:0,offsetY:0,angle:0,squash:1,x:.5,y:.5,branches:7};
  }

  function createPack(card) {
    const cardId = card.id;
    const skills = {};
    for (const skill of root.FrostFxSkills.list(card)) {
      const key = skill.key, active = key !== "normal";
      const style = card.id === "c07" ? (active ? "shield" : "impact") : card.id === "c05" ? "ice" : card.id === "c12" ? (active ? "heal" : "beam") : "impact";
      const hit = {...newLayer("hit",card.fxColor), shape:(card.id === "c05" ? "crystal" : card.id === "c07" ? (active ? "dome" : "wave") : (active ? "ring" : "flare"))};
      skills[key] = {style, colors:[card.fxColor, "#fff4db"], label:skill.name, subtitle:"",layers:card.imported || skill.type === "被动" ? [] : active ? [{...newLayer("charge",card.fxColor),shape:"seal",squash:.45},hit] : [hit],
        tuning:{chargeMs:active ? 450 : 180, travelMs:active ? 270 : 180, recoveryMs:active ? 180 : 90, scale:1, particleScale:1, lunge:1, shake:active ? .65 : .35, flash:.85, cutin:active && skill.type !== "被动"}};
      const authored = root.FrostCardDesigns?.[cardId]?.recipes?.[key];
      if (authored && skill.type !== "被动") skills[key] = clone(authored);
    }
    return {type:"frost-card-effects", version:1, cardId, skills};
  }

  root.FrostFxModel = Object.freeze({createPack});
})(globalThis);
