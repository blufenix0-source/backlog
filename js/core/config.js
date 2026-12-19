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
  '#1dd1a1', '#40bcf4', '#54a0ff', '#c084fc', '#ff6b81', '#94a3b8'
];

export const BOVEDA_PILLARS = [
  { id: 'characters', label: 'Personajes', icon: 'fa-user-astronaut',      color: '#feca57', desc: 'Individuos, Bestiario, Kaijus y Jefes organizados por carpetas.' },
  { id: 'armaments',  label: 'Armamento',  icon: 'fa-shield-halved',       color: '#40bcf4', desc: 'Mechas / Unidades autónomas combatientes y equipo portátil.' },
  { id: 'systems',    label: 'Sistemas',   icon: 'fa-wand-sparkles',       color: '#c084fc', desc: 'Sistemas de poder (Stands, Frutas, Susanoo, Hamon) y técnicas derivadas.' },
  { id: 'codex',      label: 'Códice',     icon: 'fa-book-journal-whills', color: '#00e054', desc: 'Colecciones transversales que jalan fichas sin duplicar datos.' }
];

export const BESTIARY_KINDS = [
  { id: 'boss',     label: 'Jefe',             icon: 'fa-skull',         color: '#ff5252' },
  { id: 'monster',  label: 'Monstruo / Kaiju', icon: 'fa-dragon',        color: '#ff8000' },
  { id: 'mecha',    label: 'Mecha / Vehículo', icon: 'fa-robot',         color: '#40bcf4' },
  { id: 'weapon',   label: 'Arma / Artefacto', icon: 'fa-wand-sparkles', color: '#feca57' },
  { id: 'location', label: 'Escenario',        icon: 'fa-mountain-sun',  color: '#00e054' },
  { id: 'other',    label: 'Ícono / Otro',     icon: 'fa-gem',           color: '#c084fc' }
];

export const ARSENAL_CATEGORIES = [
  { id: 'weapon',         label: 'Arma / Equipo',         short: 'Arma',     icon: 'fa-shield-halved', color: '#ff8000' },
  { id: 'stand',          label: 'Stand / Invocación',    short: 'Stand',    icon: 'fa-ghost',         color: '#c084fc' },
  { id: 'ability',        label: 'Habilidad / Técnica',   short: 'Técnica',  icon: 'fa-bolt',          color: '#40bcf4' },
  { id: 'transformation', label: 'Transformación / Fase', short: 'Fase',     icon: 'fa-fire',          color: '#ff5252' },
  { id: 'artifact',       label: 'Artefacto / Reliquia',  short: 'Reliquia', icon: 'fa-gem',           color: '#feca57' },
  { id: 'other',          label: 'Otro',                  short: 'Otro',     icon: 'fa-cube',          color: '#00e054' }
];

export const RADAR_AXES = [
  { key: 'ap',  short: 'AP / Potencia', label: 'Potencia / Ataque (AP)' },
  { key: 'spd', short: 'Velocidad',     label: 'Velocidad / Reacción' },
  { key: 'dur', short: 'Resistencia',   label: 'Resistencia / Durabilidad' },
  { key: 'rng', short: 'Alcance',       label: 'Alcance / Rango' },
  { key: 'biq', short: 'Battle IQ',     label: 'Inteligencia Táctica (BIQ)' },
  { key: 'hax', short: 'Hax',           label: 'Hax / Reglas Especiales' }
];

export const QUALITY_CHAR = [
  { key: 'writing',  label: 'Escritura / Desarrollo' },
  { key: 'design',   label: 'Diseño / Estética' },
  { key: 'charisma', label: 'Presencia / Carisma (Aura)' },
  { key: 'kit',      label: 'Creatividad de Kit / Poder' },
  { key: 'lore',     label: 'Trasfondo / Simbolismo' },
  { key: 'peaks',    label: 'Momentos Cumbre (Peaks)' }
];

export const QUALITY_UNIT = [
  { key: 'writing',  label: 'Ingeniería / Concepto' },
  { key: 'design',   label: 'Diseño / Chasis' },
  { key: 'charisma', label: 'Peso Bélico / Iconicidad' },
  { key: 'kit',      label: 'Versatilidad de Armamento' },
  { key: 'lore',     label: 'Trasfondo / Historial' },
  { key: 'peaks',    label: 'Despliegues Cumbre (Peaks)' }
];

export const COMBAT_ROLES = [
  '', 'Vanguardia / Asalto', 'Tanque / Muralla', 'Velocista / Asesino',
  'Tirador / Artillería', 'Control / Trampas', 'Soporte / Utilidad',
  'Invocador', 'Especialista Hax'
];

export const AFFINITIES = [
  '', 'Físico / Cinético', 'Fuego / Térmico', 'Hielo / Criogénico',
  'Rayo / Electromagnético', 'Luz / Solar', 'Oscuridad / Sombra',
  'Espiritual / Alma', 'Cósmico / Espacio-Tiempo', 'Tecnológico / Haz',
  'Biológico / Mutación'
];

export const DEFAULT_POWER_TIERS = [
  { id: 'pt_cosmic',   name: 'Cósmico / Universal',  color: '#c084fc', desc: 'Alteración de realidad, universos o escala cósmica' },
  { id: 'pt_planet',   name: 'Estelar / Planetario', color: '#ff5252', desc: 'Capacidad de destruir planetas o estrellas' },
  { id: 'pt_country',  name: 'Continental / País',   color: '#ff8000', desc: 'Amenazas de escala nacional o continental' },
  { id: 'pt_city',     name: 'Ciudad / Isla',        color: '#feca57', desc: 'Destrucción masiva de ciudades o islas' },
  { id: 'pt_building', name: 'Edificio / Bloque',    color: '#40bcf4', desc: 'Combate sobrehumano de alto impacto urbano' },
  { id: 'pt_street',   name: 'Callejero / Humano',   color: '#00e054', desc: 'Artes marciales, táctico, sigilo o nivel humano pico' }
];

export const TL_DIVISIONS = [
  { id: 'franchises', label: 'Franquicias / Obras', icon: 'fa-film',                color: '#00e054', desc: 'Rankea entregas de una saga o catálogos de juegos, anime, cine y manga.' },
  { id: 'characters', label: 'Personajes',          icon: 'fa-user-astronaut',      color: '#feca57', desc: 'Rankea individuos, versiones específicas, formas o criaturas.' },
  { id: 'armaments',  label: 'Armamento',           icon: 'fa-shield-halved',       color: '#40bcf4', desc: 'Rankea mechas / unidades autónomas, vehículos y armas portátiles.' },
  { id: 'systems',    label: 'Sistemas',            icon: 'fa-wand-sparkles',       color: '#c084fc', desc: 'Rankea Stands, Frutas, Susanoos, magias o técnicas derivadas.' },
  { id: 'codex',      label: 'Códice',              icon: 'fa-book-journal-whills', color: '#ff8000', desc: 'Rankea colecciones temáticas transversales o sube tus propias imágenes.' }
];

export const DEFAULT_TIER_ROWS = [
  { label: 'S', color: '#ff5252' },
  { label: 'A', color: '#ff8000' },
  { label: 'B', color: '#feca57' },
  { label: 'C', color: '#00e054' },
  { label: 'D', color: '#40bcf4' }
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

export const VS_STAT_PRESETS = {
  combat:    { label: 'Combate Clásico',       stats: ['Fuerza', 'Velocidad', 'Resistencia', 'Battle IQ', 'Habilidades / Hax', 'Arsenal', 'Experiencia'] },
  character: { label: 'Personaje / Narrativa', stats: ['Diseño', 'Carisma', 'Desarrollo', 'Presencia', 'Lore', 'Momentos Peak'] },
  squad:     { label: 'Guerra de Escuadrones', stats: ['Fuerza Conjunta', 'Estrategia / Liderazgo', 'Sinergia', 'Habilidades / Hax', 'Resistencia', 'Versatilidad'] }
};

export const VS_DIFFICULTIES = {
  'No Diff':      { color: '#00e054', bg: 'rgba(0,224,84,0.16)',   desc: 'Dominio absoluto' },
  'Low Diff':     { color: '#40bcf4', bg: 'rgba(64,188,244,0.16)', desc: 'Victoria cómoda' },
  'Mid Diff':     { color: '#feca57', bg: 'rgba(254,202,87,0.16)', desc: 'Pelea pareja / clara' },
  'High Diff':    { color: '#ff8000', bg: 'rgba(255,128,0,0.16)',  desc: 'Victoria muy trabajada' },
  'Extreme Diff': { color: '#ff5252', bg: 'rgba(255,82,82,0.18)',  desc: 'Al límite / por los pelos' }
};
