(function(root){
  'use strict';
  const book=()=>root.MigrationCatalog;
  const chapter=point=>point?.mapChapter&&book()?.chapters.find(c=>c.id===point.mapChapter);
  const monster=id=>book()?.monsters[id];
  function enemies(point){
    if(!chapter(point)||!Array.isArray(point.monsterTeam))return null;
    return point.monsterTeam.map((id,slot)=>{const m=monster(id);return {id,slot,name:m?.name||id,img:m?.portrait||'',role:id===point.mainBoss?'正 Boss':id===point.subBoss?'副 Boss':'随从',rank:m?.rank,mechanic:m?.mechanic,skills:m?.skills||[]};});
  }
  function style(chapter){return `background-image:url('${chapter.image}');`;}
  function scene(point){return chapter(point)?.image||null;}
  function applyScene(node,point){node.classList.toggle('migration-scene',!!chapter(point));}
  root.MigrationUI=Object.freeze({chapter,monster,enemies,style,scene,applyScene});
})(globalThis);
