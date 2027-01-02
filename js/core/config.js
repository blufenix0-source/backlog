export const DB_CONFIG = {
  NAME: 'MediaVaultOfflineDB',
  VERSION: 1,
  STORE: 'vault_state',
  KEY: 'main',
  LS_BACKUP: 'mediavault_backup_state'
};

export const FORMATS = [
  { id: 'libros',      name: 'Libros',         singular: 'Libro',         icon: 'fa-book-open', accent: '#00e054' },
  { id: 'videojuegos', name: 'Videojuegos',    singular: 'Videojuego',    icon: 'fa-gamepad',   accent: '#40bcf4' },
  { id: 'peliculas',   name: 'Películas',      singular: 'Película',      icon: 'fa-film',      accent: '#ff8000' },
  { id: 'series',      name: 'Series',         singular: 'Serie',         icon: 'fa-tv',        accent: '#a855f7' },
  { id: 'anime',       name: 'Anime',          singular: 'Anime',         icon: 'fa-dragon',    accent: '#f43f5e' },
  { id: 'comics',      name: 'Cómics / Manga', singular: 'Cómic / Manga', icon: 'fa-mask',      accent: '#eab308' }
];

export const STATUS_MAP = {
  all:       { label: 'Todos',      icon: 'fa-border-all',     color: 'text-white',     dot: 'bg-white',     pillCls: '' },
  backlog:   { label: 'En espera',  icon: 'fa-hourglass-half', color: 'text-lb-blue',   dot: 'bg-lb-blue',   pillCls: 'bg-[#40bcf4]/15 text-[#40bcf4] border-[#40bcf4]/35' },
  playing:   { label: 'En curso',   icon: 'fa-play',           color: 'text-lb-orange', dot: 'bg-lb-orange', pillCls: 'bg-[#ff8000]/15 text-[#ff8000] border-[#ff8000]/35' },
  completed: { label: 'Completado', icon: 'fa-check',          color: 'text-lb-green',  dot: 'bg-lb-green',  pillCls: 'bg-[#00e054]/15 text-[#00e054] border-[#00e054]/35' },
  dropped:   { label: 'Abandonado', icon: 'fa-ban',            color: 'text-red-400',   dot: 'bg-red-500',   pillCls: 'bg-red-500/15 text-red-300 border-red-500/35' }
};

export const STATUS_CYCLE = ['backlog', 'playing', 'completed', 'dropped'];

export const PRESET_COLORS = [
  '#ff5252', '#ff8000', '#ff9f43', '#feca57', '#00e054',
  '#1dd1a1', '#40bcf4', '#54a0ff', '#a55eea', '#ff6b81', '#8395a7'
];

export const DEFAULT_TIER_ROWS = [
  { label: 'S', color: '#ff5252' },
  { label: 'A', color: '#ff9f43' },
  { label: 'B', color: '#feca57' },
  { label: 'C', color: '#40bcf4' },
  { label: 'D', color: '#1dd1a1' }
];

export const EXTRA_TIER_ROWS = [
  { id: 'S', label: 'S', color: '#ff5252' },
  { id: 'A', label: 'A', color: '#ff9f43' },
  { id: 'B', label: 'B', color: '#feca57' },
  { id: 'C', label: 'C', color: '#40bcf4' },
  { id: 'D', label: 'D', color: '#1dd1a1' }
];

export const UNIT_PRESETS = [
  { id: 'Cap.',   label: 'Capítulos (Cap.)' },
  { id: 'Ep.',    label: 'Episodios (Ep.)' },
  { id: 'Pág.',   label: 'Páginas (Pág.)' },
  { id: 'Tomo',   label: 'Tomos / Volúmenes' },
  { id: '%',      label: 'Porcentaje (%)' },
  { id: 'Misión', label: 'Misiones / Niveles' },
  { id: 'Arco',   label: 'Arcos / Rutas' },
  { id: 'Parte',  label: 'Partes / Actos' }
];

export const DEFAULT_UNIT_BY_FORMAT = {
  libros:      'Pág.',
  videojuegos: 'Cap.',
  peliculas:   'Parte',
  series:      'Ep.',
  anime:       'Ep.',
  comics:      'Cap.'
};

export const REPLAY_PRESET_LABELS = [
  'Pasada #1 (Original)',
  'Nueva Partida+ (NG+)',
  'Segunda Ruta / Final Verdadero',
  'Práctica de Idioma / Voces JP',
  'Otra Versión / Remake',
  'Modo Difícil / 100%',
  'Relectura / Rewatch'
];

export const CANON_TAGS = [
  { id: 'main',      label: 'Canon Principal',          color: '#00e054' },
  { id: 'spinoff',   label: 'Spin-off / Secundario',    color: '#40bcf4' },
  { id: 'alt',       label: 'Universo / Línea Alterna', color: '#c084fc' },
  { id: 'crossover', label: 'Crossover Oficial',        color: '#feca57' },
  { id: 'noncanon',  label: 'No Canon / Relleno',       color: '#94a3b8' }
];

export const EDITION_RULES = [
  { id: 'standard',  label: 'Entrega Estándar / Base + DLC Integrado', color: '#00e054' },
  { id: 'separate',  label: 'Experiencia Separada (Rejugable aparte)', color: '#40bcf4' },
  { id: 'redundant', label: 'Omitida / Port Redundante (No penaliza %)', color: '#64748b' }
];

export const REPLAY_REASONS = [
  'Cambios Mecánicos',
  'Jefes / Balance / Dificultad',
  'Salto Gráfico / Remake',
  'Nueva Ruta / Contenido Historia',
  'Traducción / Idioma Original'
];

export const FR_STATUS = [
  { id: 'up_to_date', label: 'Al día',       color: '#00e054' },
  { id: 'active',     label: 'En curso',     color: '#40bcf4' },
  { id: 'paused',     label: 'En pausa',     color: '#feca57' },
  { id: 'completed',  label: 'Cerrada 100%', color: '#c084fc' },
  { id: 'backlog',    label: 'Por empezar',  color: '#94a3b8' }
];

export const MONTHS_ES = [
  { id: '01', name: 'Enero',      short: 'Ene', seasonId: 'winter' },
  { id: '02', name: 'Febrero',    short: 'Feb', seasonId: 'winter' },
  { id: '03', name: 'Marzo',      short: 'Mar', seasonId: 'winter' },
  { id: '04', name: 'Abril',      short: 'Abr', seasonId: 'spring' },
  { id: '05', name: 'Mayo',       short: 'May', seasonId: 'spring' },
  { id: '06', name: 'Junio',      short: 'Jun', seasonId: 'spring' },
  { id: '07', name: 'Julio',      short: 'Jul', seasonId: 'summer' },
  { id: '08', name: 'Agosto',     short: 'Ago', seasonId: 'summer' },
  { id: '09', name: 'Septiembre', short: 'Sep', seasonId: 'summer' },
  { id: '10', name: 'Octubre',    short: 'Oct', seasonId: 'autumn' },
  { id: '11', name: 'Noviembre',  short: 'Nov', seasonId: 'autumn' },
  { id: '12', name: 'Diciembre',  short: 'Dic', seasonId: 'autumn' }
];

export const SEASONS_ES = [
  { id: 'winter', name: 'Invierno',  emoji: '❄️', icon: 'fa-snowflake', color: '#38bdf8', rangeLabel: 'Ene – Mar', months: ['01', '02', '03'], defaultMonth: '01' },
  { id: 'spring', name: 'Primavera', emoji: '🌸', icon: 'fa-seedling',  color: '#4ade80', rangeLabel: 'Abr – Jun', months: ['04', '05', '06'], defaultMonth: '04' },
  { id: 'summer', name: 'Verano',    emoji: '☀️', icon: 'fa-sun',       color: '#facc15', rangeLabel: 'Jul – Sep', months: ['07', '08', '09'], defaultMonth: '07' },
  { id: 'autumn', name: 'Otoño',     emoji: '🍂', icon: 'fa-leaf',      color: '#fb923c', rangeLabel: 'Oct – Dic', months: ['10', '11', '12'], defaultMonth: '10' }
];

export const LANGUAGE_PRESETS = [
  'Japonés (Texto y Voces)',
  'Voces JP / Texto ES',
  'Voces JP / Texto EN',
  'Voces EN / Texto ES',
  'Inglés (Texto y Voces)',
  'Español Latino',
  'Español España',
  'Original Subtitulado'
];

/* --------------------------------------------------------------------------
 * LA BÓVEDA: PILARES, EJES DE COMBATE, SUB-NOTAS Y RELACIONES
 * -------------------------------------------------------------------------- */
export const VAULT_KINDS = [
  { id: 'character', name: 'Personajes',  singular: 'Personaje',        short: 'Pers.',   icon: 'fa-user',          color: '#feca57', hasTechniques: false },
  { id: 'bestiary',  name: 'Bestiario',   singular: 'Criatura / Jefe',  short: 'Bestia',  icon: 'fa-dragon',        color: '#f43f5e', hasTechniques: false },
  { id: 'mecha',     name: 'Mechas',      singular: 'Mecha / Unidad',   short: 'Mecha',   icon: 'fa-robot',         color: '#38bdf8', hasTechniques: false },
  { id: 'weapon',    name: 'Armas',       singular: 'Arma / Artefacto', short: 'Arma',    icon: 'fa-shield-halved', color: '#fb923c', hasTechniques: false },
  { id: 'system',    name: 'Sistemas',    singular: 'Sistema de Poder', short: 'Sistema', icon: 'fa-atom',          color: '#c084fc', hasTechniques: true  },
  { id: 'ability',   name: 'Habilidades', singular: 'Habilidad',        short: 'Hab.',    icon: 'fa-bolt',          color: '#00e054', hasTechniques: true  }
];

export const VAULT_COMBAT_AXES = [
  { id: 'ap',  label: 'Potencia / AP', short: 'AP' },
  { id: 'spd', label: 'Velocidad',     short: 'VEL' },
  { id: 'dur', label: 'Resistencia',   short: 'RES' },
  { id: 'rng', label: 'Alcance',       short: 'ALC' },
  { id: 'biq', label: 'Battle IQ',     short: 'BIQ' },
  { id: 'hax', label: 'Hax / Esp.',    short: 'HAX' }
];

export const VAULT_QUALITY_AXES = [
  { id: 'writing',  label: 'Escritura / Rol' },
  { id: 'design',   label: 'Diseño Visual' },
  { id: 'charisma', label: 'Carisma / Impacto' },
  { id: 'kit',      label: 'Creatividad de Kit' },
  { id: 'lore',     label: 'Trasfondo / Lore' },
  { id: 'peaks',    label: 'Momentos Cumbre' }
];

export const VAULT_LINK_RELATIONS = [
  'Usuario',
  'Portador Actual',
  'Portador Anterior',
  'Piloto',
  'Invocador / Domador',
  'Huésped / Jinchuriki',
  'Avatar / Stand / Persona',
  'Creador / Forjador',
  'Compañero / Dúo',
  'Fusión / Evolución'
];
