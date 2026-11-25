// Placeholder content until A@W delivers real data.
// This is the only place material content lives: replace it here.
// Each item: [name, description, optional image URL]. Without an image a placeholder swatch is drawn.
export const PARTNER = 'Partner TBC';
// Les Couleurs Le Corbusier as offered by JUNG (hex values estimated from photos; replace with official values)
export const LC = {
  noirIvoire:          '#23232b', // 4320E noir d'ivoire
  blancIvoire:         '#ece6d3', // 4320B blanc ivoire
  rougeVermillon31:    '#a8172a', // 32090 rouge vermillon 31
  ombreNaturelle31:    '#4a463f', // 32140 ombre naturelle 31
  ombreNaturelleClaire:'#a39c94', // 32142 ombre naturelle claire
  rougeVermillon59:    '#b71c25', // 4320A rouge vermillon 59
  vertOliveVif:        '#8f8f1a', // 4320F vert olive vif
  terreOmbreBrulee59:  '#2e2826', // 4320J terre d'ombre brûlée 59
  bleuOutremer59:      '#1f3fbf', // 4320K bleu outremer 59
  orangeVif:           '#c4391c', // 4320S orange vif
  bleuOutremerFonce:   '#1c2556', // 4320T bleu outremer foncé
  bleuCeruleen31:      '#1f6a8e', // 32030 bleu céruléen 31
};
// Each category has a colour per theme (themes: see THEMES in config.js) and a material DNA: how its
// particles behave. stiff = pull back into shape · fold = slow folding · flow = turbulence ·
// size / alpha = particle size and opacity (glass: larger, see-through)
// arch: how the portal builds itself out of it: [block length along its LED walls (m), rows across its depth]
//   (stone: big voussoirs, wood: long staves, metal: thin ribs, textile: a fine weave of short pieces)
// bell: its sound from the station's speaker: partials [ratio, level] above the category's note, decay (s)
//   (wood short and warm, metal long and bright, glass high)
export const CATEGORIES = [
  { name: 'Stone & Ceramics', colors: { light: LC.ombreNaturelle31, dark: LC.ombreNaturelleClaire },
    dna: { stiff: 2.2, fold: 0.12, flow: 0.25, size: 0.85, alpha: 1 },
    arch: [0.7, 2], bell: { partials: [[1, 0.08], [2.76, 0.03], [5.4, 0.01]], decay: 1.6 }, items: [
    ['Natural stone', 'Quarried blocks cut into slabs for floors, facades and worktops. Every piece has its own veining.'],
    ['Terrazzo', 'Marble and glass chips set in a cement or resin binder, ground smooth into a speckled surface.'],
    ['Porcelain tile', 'Dense fired ceramic that barely absorbs water, from thin wall tiles to large outdoor slabs.'],
    ['Clay brick', 'Fired clay units: a traditional facade material, now often reclaimed and reused.'],
    ['Zellige', 'Hand-cut glazed terracotta tiles whose uneven surfaces play with the light.'] ] },
  { name: 'Wood', colors: { light: LC.orangeVif, dark: LC.orangeVif },
    dna: { stiff: 1.3, fold: 0.12, flow: 0.5, size: 0.9, alpha: 0.95 },
    arch: [1.6, 6], bell: { partials: [[1, 0.1], [3.9, 0.02]], decay: 1.1 }, items: [
    ['Oak parquet', 'Solid or engineered oak strips laid in patterns such as herringbone or chevron.'],
    ['CLT panels', 'Cross-laminated timber: glued layers of boards that form load-bearing walls and floors.'],
    ['Cork', 'Bark harvested without felling the tree. Warm, acoustic and naturally fire-resistant.'],
    ['Bamboo', 'A fast-growing grass pressed into boards and beams, harder than many hardwoods.'],
    ['Acoustic slats', 'Timber slats on a felt backing that absorb sound and add rhythm to a wall.'] ] },
  { name: 'Metal', colors: { light: LC.bleuOutremerFonce, dark: LC.bleuCeruleen31 },
    dna: { stiff: 1.9, fold: 0.1, flow: 0.3, size: 0.75, alpha: 1 },
    arch: [0.45, 1], bell: { partials: [[1, 0.06], [2.4, 0.05], [4.1, 0.03], [6.3, 0.02]], decay: 4.5 }, items: [
    ['Corten steel', 'Weathering steel that forms a stable rust layer and protects itself without paint.'],
    ['Perforated aluminium', 'Lightweight sheets punched with patterns for sun screening, ventilation and filtered views.'],
    ['Brushed brass', 'A copper-zinc alloy with a satin finish that develops a warm patina over time.'],
    ['Zinc cladding', 'Durable roofing and facade sheet that weathers to a soft blue-grey.'] ] },
  { name: 'Glass & Light', colors: { light: LC.bleuCeruleen31, dark: LC.blancIvoire },
    dna: { stiff: 1.0, fold: 0.2, flow: 0.5, size: 1.5, alpha: 0.5 },
    arch: [0.9, 3], bell: { partials: [[2, 0.05], [5, 0.03], [8.2, 0.015]], decay: 3 }, items: [
    ['Smart glass', 'Glazing that switches from clear to opaque at the press of a button.'],
    ['Glass block', 'Hollow glass units that let light through while keeping privacy.'],
    ['Linear lighting', 'Continuous LED profiles built into ceilings, walls and furniture.'],
    ['Daylight systems', 'Light shelves, tubes and louvres that bring daylight deeper into a building.'] ] },
  { name: 'Textile & Acoustics', colors: { light: LC.rougeVermillon31, dark: LC.rougeVermillon31 },
    dna: { stiff: 0.9, fold: 0.15, flow: 0.6, size: 0.9, alpha: 0.9 },
    arch: [0.25, 8], bell: { partials: [[1, 0.07], [2, 0.02]], decay: 1.4 }, items: [
    ['Wool felt', 'Compressed wool fibres: soft, sound-absorbing and naturally flame-retardant.'],
    ['Acoustic baffles', 'Suspended panels that tame reverberation in open offices and halls.'],
    ['Woven facade mesh', 'Stainless steel or fibre mesh that gives a facade the depth of a textile.'],
    ['Recycled PET textile', 'Fabrics and panels made from recycled plastic bottles.'] ] },
  { name: 'Bio-based', colors: { light: LC.vertOliveVif, dark: LC.vertOliveVif },
    dna: { stiff: 0.7, fold: 0.3, flow: 1.1, size: 1.0, alpha: 0.9 },
    arch: [0.4, 3], bell: { partials: [[1, 0.07], [1.5, 0.03], [3, 0.01]], decay: 2.4 }, items: [
    ['Mycelium panels', 'Grown from fungal roots and agricultural waste. Light, insulating and compostable.'],
    ['Hempcrete', 'Hemp shiv mixed with lime: a breathable wall material that stores carbon.'],
    ['Rammed earth', 'Layers of compacted soil forming massive, thermally stable walls.'],
    ['Seaweed insulation', 'Dried seaweed used as insulation, naturally resistant to rot and fire.'],
    ['Straw panels', 'Compressed straw boards for walls and partitions, a by-product of grain farming.'] ] },
  { name: 'Surfaces & Tech', colors: { light: LC.bleuOutremer59, dark: LC.bleuOutremer59 },
    dna: { stiff: 2.0, fold: 0.06, flow: 0.25, size: 0.8, alpha: 1 },
    arch: [0.5, 4], bell: { partials: [[1, 0.06], [3, 0.03], [5, 0.02]], decay: 1.8 }, items: [
    ['Microcement', 'A thin, seamless cement coating for floors, walls and even furniture.'],
    ['Lime plaster', 'Breathable traditional plaster with a soft, matt, slightly cloudy finish.'],
    ['Solid surface', 'A non-porous acrylic material shaped into seamless counters and sinks.'],
    ['Recycled composites', 'Panels pressed from recycled plastics, textiles or paper, each with its own pattern.'],
    ['Kinetic facade', 'Facade elements that move with the sun, the wind or data.'],
    ['3D-printed concrete', 'Walls printed layer by layer, making curves possible without formwork.'] ] },
];
