/* Fixed atlas coordinates supplied in the generation prompts; no image inspection. */
const SUNLIT_ICON_CELLS = {compass:0,map:1,crew:2,shop:3,coin:4,arrow:5,flag:6,chest:7,check:8,help:9,refresh:10,locate:11,heart:12,bolt:13,sun:14,close:15,chevron:16,swap:17,all:18,supplies:19,materials:20,equipment:21,shards:22,evidence:23};
function sunlitIcon(name, className = '') {
  const aliases = {search:'locate',star:'sun',gold:'coin',stamina:'bolt',craft:'equipment',bag:'supplies'};
  const cell = SUNLIT_ICON_CELLS[aliases[name] || name] ?? SUNLIT_ICON_CELLS.compass;
  return `<span class="ui-icon sunlit-icon ${className}" data-sunlit-icon="${aliases[name] || name}" aria-hidden="true" style="--sunlit-x:${(cell%6)*20}%;--sunlit-y:${Math.floor(cell/6)*100/3}%"></span>`;
}
