import { appState, uiState, getWorkById, syncFranchiseMirrors } from '../core/state.js';
import { saveStateToDB } from '../core/db.js';
import {
  esc,
  escJsAttr,
  uid,
  createStylizedOfflinePoster,
  convertUrlToOfflineBase64,
  showToast
} from '../core/utils.js';
import { openDetailsModal } from './work-modal.js';

const searchCtx = {
  reselectItemId: null,
  targetFranchiseId: null,
  sourceFilter: 'ALL',
  rawCovers: [],
  displayedCovers: []
};

export function openSearchModal(presetFormat = null, options = {}) {
  const host = document.getElementById('modal-search');
  if (!host) return;

  searchCtx.reselectItemId = options.reselectItemId || null;
  searchCtx.targetFranchiseId = options.targetFranchiseId || null;
  searchCtx.sourceFilter = 'ALL';
  searchCtx.rawCovers = [];
  searchCtx.displayedCovers = [];

  const reselectItem = searchCtx.reselectItemId ? getWorkById(searchCtx.reselectItemId) : null;
  const targetFr = searchCtx.targetFranchiseId
    ? (appState.settings?.franchiseHubV3?.list || []).find((f) => f.id === searchCtx.targetFranchiseId)
    : null;

  const activeFormat =
    (reselectItem && reselectItem.format) ||
    (presetFormat && presetFormat !== 'mixed' ? presetFormat : null) ||
    (uiState.currentFormatId && uiState.currentFormatId !== 'mixed' ? uiState.currentFormatId : 'videojuegos');

  const modalHeading = reselectItem
    ? `Cambiar Portada: ${reselectItem.title}`
    : targetFr
      ? `Añadir obra a: ${targetFr.name}`
      : 'Buscador Multi-Portada';

  host.innerHTML = `
    <div class="bg-lb-surface border border-lb-border rounded-2xl max-w-4xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden my-auto">
      <div class="px-4 py-3.5 bg-lb-elevated/60 border-b border-lb-border flex items-center justify-between gap-2">
        <div class="flex items-center gap-2 min-w-0">
          <i class="fa-solid fa-wand-magic-sparkles text-lb-green text-base flex-shrink-0"></i>
          <div class="min-w-0">
            <div class="flex items-center gap-2 flex-wrap">
              <h2 class="text-sm sm:text-base font-extrabold text-white truncate">${esc(modalHeading)}</h2>
              <span class="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-lb-green/15 text-lb-green border border-lb-green/30">
                Sin Claves · Bases Abiertas
              </span>
            </div>
            <p class="text-[11px] text-lb-text truncate">Steam CDN, VNDB, IMDb, TVMaze, AniList, MAL, Kitsu, OpenLibrary, Google Books, Archive e iTunes HD.</p>
          </div>
        </div>
        <button type="button" onclick="ShelfSearch.close()" class="w-8 h-8 rounded-lg bg-lb-elevated hover:bg-lb-border text-lb-text hover:text-white flex items-center justify-center flex-shrink-0">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>

      <div class="p-3.5 sm:p-5 overflow-y-auto overflow-x-hidden space-y-4 flex-1">
        <div class="space-y-2.5">
          <div class="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <div class="sm:col-span-3">
              <select id="search-format-select" class="w-full h-10 px-3 rounded-xl bg-[#14181c] border border-lb-border text-white text-xs font-bold focus:outline-none focus:border-lb-green">
                <option value="libros" ${activeFormat === 'libros' ? 'selected' : ''}>📚 Libro</option>
                <option value="videojuegos" ${activeFormat === 'videojuegos' ? 'selected' : ''}>🎮 Videojuego</option>
                <option value="peliculas" ${activeFormat === 'peliculas' ? 'selected' : ''}>🎬 Película</option>
                <option value="series" ${activeFormat === 'series' ? 'selected' : ''}>📺 Serie</option>
                <option value="anime" ${activeFormat === 'anime' ? 'selected' : ''}>⛩️ Anime</option>
                <option value="comics" ${activeFormat === 'comics' ? 'selected' : ''}>🗯️ Cómic / Manga</option>
              </select>
            </div>

            <div class="sm:col-span-7 relative">
              <input id="search-query-input"
                     type="text"
                     value="${esc(reselectItem ? reselectItem.title : '')}"
                     placeholder="Escribe la obra: Persona 3, Castlevania, JoJo, Berserk, Dune..."
                     onkeydown="if(event.key==='Enter') ShelfSearch.execute()"
                     class="w-full h-10 pl-9 pr-3 rounded-xl bg-[#14181c] border border-lb-border text-white text-xs sm:text-sm placeholder:text-lb-text/60 focus:outline-none focus:border-lb-green" />
              <i class="fa-solid fa-magnifying-glass absolute left-3 top-3 text-lb-text text-xs"></i>
            </div>

            <div class="sm:col-span-2">
              <button type="button" onclick="ShelfSearch.execute()" class="w-full h-10 rounded-xl bg-lb-green hover:bg-[#00c84b] text-black font-extrabold text-xs flex items-center justify-center gap-1.5 shadow">
                <span>Buscar</span>
              </button>
            </div>
          </div>

          <div class="flex items-center gap-1.5 flex-wrap text-[11px]">
            <span class="text-lb-text">Probar motor:</span>
            <button type="button" onclick="ShelfSearch.quickDemo('libros', 'Dracula Bram Stoker')" class="px-2 py-1 rounded-lg bg-lb-elevated hover:bg-lb-border text-white">📚 Dracula</button>
            <button type="button" onclick="ShelfSearch.quickDemo('videojuegos', 'Castlevania')" class="px-2 py-1 rounded-lg bg-lb-elevated hover:bg-lb-border text-white">🎮 Castlevania</button>
            <button type="button" onclick="ShelfSearch.quickDemo('peliculas', 'Nosferatu')" class="px-2 py-1 rounded-lg bg-lb-elevated hover:bg-lb-border text-white">🎬 Nosferatu</button>
            <button type="button" onclick="ShelfSearch.quickDemo('series', 'The Witcher')" class="px-2 py-1 rounded-lg bg-lb-elevated hover:bg-lb-border text-white">📺 The Witcher</button>
            <button type="button" onclick="ShelfSearch.quickDemo('anime', 'Cowboy Bebop')" class="px-2 py-1 rounded-lg bg-lb-elevated hover:bg-lb-border text-white">⛩️ Cowboy Bebop</button>
            <button type="button" onclick="ShelfSearch.quickDemo('comics', 'Berserk')" class="px-2 py-1 rounded-lg bg-lb-elevated hover:bg-lb-border text-white">🗯️ Berserk</button>
          </div>
        </div>

        <!-- Portada manual: archivo local o URL -->
        <div class="bg-[#14181c] rounded-xl p-2.5 border border-lb-border/80">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-[11px] font-semibold text-lb-text flex items-center gap-1.5">
              <i class="fa-solid fa-upload text-lb-blue"></i>
              <span>¿Tienes una portada descargada o un enlace directo?</span>
            </span>
            <button type="button" onclick="ShelfSearch.toggleManualBox()" class="text-[11px] font-bold text-lb-blue hover:underline">
              Subir archivo o pegar URL
            </button>
          </div>
          <div id="manual-cover-box" class="hidden mt-2.5 pt-2.5 border-t border-lb-border grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input id="manual-title-input" type="text" placeholder="Título de la obra..." class="px-3 py-1.5 rounded-lg bg-lb-surface border border-lb-border text-white text-xs focus:outline-none" />
            <input id="manual-url-input" type="url" placeholder="https://... enlace de imagen" class="px-3 py-1.5 rounded-lg bg-lb-surface border border-lb-border text-white text-xs focus:outline-none" />
            <div class="flex items-center gap-1.5">
              <label class="flex-1 cursor-pointer bg-lb-elevated hover:bg-lb-border text-white text-xs font-semibold py-1.5 px-2.5 rounded-lg text-center truncate">
                <i class="fa-solid fa-file-image mr-1"></i>Subir foto
                <input type="file" accept="image/*" onchange="ShelfSearch.uploadLocal(event)" class="hidden" />
              </label>
              <button type="button" onclick="ShelfSearch.saveManualUrl()" class="bg-lb-blue text-black font-bold text-xs py-1.5 px-3 rounded-lg">
                Usar URL
              </button>
            </div>
          </div>
        </div>

        <div id="search-loading" class="hidden py-8 text-center space-y-2">
          <i class="fa-solid fa-circle-notch fa-spin text-2xl text-lb-green"></i>
          <p id="search-loading-text" class="text-xs text-lb-text">Extrayendo galerías de portadas en paralelo...</p>
        </div>

        <div id="search-results-area" class="space-y-3"></div>
      </div>
    </div>
  `;

  host.classList.remove('hidden');
  host.onclick = (e) => { if (e.target === host) closeSearchModal(); };

  if (reselectItem) {
    executeMediaSearch();
  } else {
    setTimeout(() => document.getElementById('search-query-input')?.focus(), 50);
  }
}

export function closeSearchModal() {
  const host = document.getElementById('modal-search');
  if (host) {
    host.classList.add('hidden');
    host.innerHTML = '';
  }
  searchCtx.reselectItemId = null;
  searchCtx.targetFranchiseId = null;
}

function pushUniqueCover(list, item) {
  if (!item || !item.url) return;
  const cleanUrl = String(item.url).replace(/^http:\/\//i, 'https://');
  if (!list.some((c) => c.url === cleanUrl)) {
    list.push({
      title: item.title || 'Obra',
      url: cleanUrl,
      source: item.source || 'Catálogo',
      label: item.label || item.source || 'Portada'
    });
  }
}

async function fetchImdbPublicSuggestions(query) {
  const cleanQ = query.trim().toLowerCase().replace(/[^a-z0-9 ]/g, '').trim();
  if (!cleanQ) return [];
  const firstChar = cleanQ[0] || 'x';
  const targetUrl = `https://v3.sg.media-imdb.com/suggestion/${firstChar}/${encodeURIComponent(cleanQ)}.json`;
  const endpoints = [
    targetUrl,
    `https://corsproxy.io/?${encodeURIComponent(targetUrl)}`,
    `https://api.allorigins.win/raw?url=${encodeURIComponent(targetUrl)}`
  ];

  for (const ep of endpoints) {
    try {
      const res = await fetch(ep);
      if (res.ok) {
        const data = await res.json();
        if (data && Array.isArray(data.d)) return data.d;
      }
    } catch (_) {}
  }
  return [];
}

async function executeMediaSearch() {
  const format = document.getElementById('search-format-select')?.value || 'videojuegos';
  const query = (document.getElementById('search-query-input')?.value || '').trim();
  const resultsArea = document.getElementById('search-results-area');
  const loadingEl = document.getElementById('search-loading');

  if (!query) {
    showToast('Escribe el nombre de una obra para buscar portadas.', 'info');
    return;
  }

  if (resultsArea) resultsArea.innerHTML = '';
  searchCtx.sourceFilter = 'ALL';
  if (loadingEl) {
    loadingEl.classList.remove('hidden');
    document.getElementById('search-loading-text').textContent = `Extrayendo portadas de bases abiertas para "${query}"...`;
  }

  const allCovers = [];

  try {
    if (format === 'libros') {
      const [olRes, gbRes, appleBooksRes] = await Promise.allSettled([
        fetch(`https://openlibrary.org/search.json?q=${encodeURIComponent(query)}&limit=20`).then((r) => r.json()),
        fetch(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(query)}&maxResults=24`).then((r) => r.json()),
        fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(query)}&entity=ebook&limit=14`).then((r) => r.json())
      ]);

      const workKeysToExpand = [];
      if (olRes.status === 'fulfilled' && Array.isArray(olRes.value?.docs)) {
        olRes.value.docs.forEach((doc) => {
          const title = doc.title + (doc.author_name ? ` — ${doc.author_name[0]}` : '');
          if (doc.cover_i) {
            pushUniqueCover(allCovers, {
              title,
              url: `https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg`,
              source: 'OpenLibrary',
              label: `Edición (${doc.first_publish_year || 'Clásica'})`
            });
          }
          if (doc.cover_edition_key) {
            pushUniqueCover(allCovers, {
              title,
              url: `https://covers.openlibrary.org/b/olid/${doc.cover_edition_key}-L.jpg?default=false`,
              source: 'OpenLibrary',
              label: 'Edición Principal'
            });
          }
          if (Array.isArray(doc.edition_key)) {
            doc.edition_key.slice(0, 6).forEach((olid, idx) => {
              pushUniqueCover(allCovers, {
                title,
                url: `https://covers.openlibrary.org/b/olid/${olid}-L.jpg?default=false`,
                source: 'OpenLibrary',
                label: `Editorial #${idx + 1}`
              });
            });
          }
          if (doc.key && workKeysToExpand.length < 2) workKeysToExpand.push({ key: doc.key, title });
        });
      }

      if (workKeysToExpand.length > 0) {
        const edResults = await Promise.allSettled(
          workKeysToExpand.map((w) =>
            fetch(`https://openlibrary.org${w.key}/editions.json?limit=20`)
              .then((r) => r.json())
              .then((data) => ({ data, title: w.title }))
          )
        );
        edResults.forEach((res) => {
          if (res.status === 'fulfilled' && Array.isArray(res.value.data?.entries)) {
            res.value.data.entries.forEach((ed) => {
              if (Array.isArray(ed.covers) && ed.covers[0] > 0) {
                pushUniqueCover(allCovers, {
                  title: res.value.title,
                  url: `https://covers.openlibrary.org/b/id/${ed.covers[0]}-L.jpg`,
                  source: 'OpenLibrary',
                  label: ed.publish_date ? `Ed. ${ed.publish_date}` : 'Edición Histórica'
                });
              }
            });
          }
        });
      }

      if (gbRes.status === 'fulfilled' && Array.isArray(gbRes.value?.items)) {
        gbRes.value.items.forEach((item) => {
          const info = item.volumeInfo || {};
          const links = info.imageLinks || {};
          const raw = links.extraLarge || links.large || links.medium || links.thumbnail || links.smallThumbnail;
          if (raw) {
            pushUniqueCover(allCovers, {
              title: info.title + (info.authors ? ` — ${info.authors[0]}` : ''),
              url: raw.replace('http://', 'https://').replace('&edge=curl', ''),
              source: 'Google Books',
              label: info.publisher || 'Google Books'
            });
          }
        });
      }

      if (appleBooksRes.status === 'fulfilled' && Array.isArray(appleBooksRes.value?.results)) {
        appleBooksRes.value.results.forEach((b) => {
          if (b.artworkUrl100) {
            pushUniqueCover(allCovers, {
              title: `${b.trackName || query}${b.artistName ? ' — ' + b.artistName : ''}`,
              url: b.artworkUrl100.replace('100x100bb', '1000x1000bb'),
              source: 'Apple Books HD',
              label: 'Edición Digital HD'
            });
          }
        });
      }
    } else if (format === 'videojuegos') {
      const [csRes, vndbRes, archiveRes, itunesRes] = await Promise.allSettled([
        fetch(`https://www.cheapshark.com/api/1.0/games?title=${encodeURIComponent(query)}&limit=25`).then((r) => r.json()),
        fetch('https://api.vndb.org/kana/vn', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ filters: ['search', '=', query], fields: 'title,image.url,released', results: 16 })
        }).then((r) => r.json()),
        fetch(`https://archive.org/advancedsearch.php?q=title:(${encodeURIComponent(query)})+AND+mediatype:(software)&fl[]=identifier,title,year&rows=12&output=json`).then((r) => r.json()),
        fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(query)}&entity=software&limit=14`).then((r) => r.json())
      ]);

      if (csRes.status === 'fulfilled' && Array.isArray(csRes.value)) {
        csRes.value.forEach((g) => {
          const title = g.external || query;
          if (g.steamAppID) {
            const appId = g.steamAppID;
            pushUniqueCover(allCovers, {
              title,
              url: `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appId}/library_600x900_2x.jpg`,
              source: 'Steam 600x900',
              label: `${title} (Boxart 2x)`
            });
            pushUniqueCover(allCovers, {
              title,
              url: `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appId}/library_600x900.jpg`,
              source: 'Steam 600x900',
              label: `${title} (Grid Vertical)`
            });
            pushUniqueCover(allCovers, {
              title,
              url: `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appId}/header.jpg`,
              source: 'Steam Header',
              label: `${title} (Banner)`
            });
          }
        });
      }

      if (vndbRes.status === 'fulfilled' && Array.isArray(vndbRes.value?.results)) {
        vndbRes.value.results.forEach((vn) => {
          if (vn.image?.url) {
            pushUniqueCover(allCovers, {
              title: vn.title || query,
              url: vn.image.url,
              source: 'VNDB',
              label: `${vn.title}${vn.released ? ' (' + vn.released.slice(0, 4) + ')' : ''}`
            });
          }
        });
      }

      if (archiveRes.status === 'fulfilled' && Array.isArray(archiveRes.value?.response?.docs)) {
        archiveRes.value.response.docs.forEach((doc) => {
          if (doc.identifier) {
            pushUniqueCover(allCovers, {
              title: doc.title || query,
              url: `https://archive.org/services/img/${doc.identifier}`,
              source: 'Internet Archive',
              label: `${doc.title || 'Edición Retro'}${doc.year ? ' (' + doc.year + ')' : ''}`
            });
          }
        });
      }

      if (itunesRes.status === 'fulfilled' && Array.isArray(itunesRes.value?.results)) {
        itunesRes.value.results.forEach((app) => {
          if (app.artworkUrl512 || app.artworkUrl100) {
            pushUniqueCover(allCovers, {
              title: app.trackName || query,
              url: (app.artworkUrl512 || app.artworkUrl100).replace('100x100bb', '1000x1000bb'),
              source: 'iTunes HD',
              label: app.trackName || 'Edición Digital'
            });
          }
        });
      }
    } else if (format === 'peliculas') {
      const [moviesRes, imdbList, tvmazeRes, wikiRes] = await Promise.allSettled([
        fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(query)}&entity=movie&limit=24`).then((r) => r.json()),
        fetchImdbPublicSuggestions(query),
        fetch(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(query)}`).then((r) => r.json()),
        fetch(`https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(query + ' poster')}&gsrlimit=10&prop=imageinfo&iiprop=url&format=json&origin=*`).then((r) => r.json())
      ]);

      if (moviesRes.status === 'fulfilled' && Array.isArray(moviesRes.value?.results)) {
        moviesRes.value.results.forEach((item) => {
          if (item.artworkUrl100) {
            const year = item.releaseDate ? item.releaseDate.slice(0, 4) : '';
            const title = item.trackName || query;
            pushUniqueCover(allCovers, {
              title,
              url: item.artworkUrl100.replace('100x100bb', '1000x1000bb'),
              source: 'iTunes HD',
              label: `${title}${year ? ' (' + year + ')' : ''}`
            });
          }
        });
      }

      if (imdbList.status === 'fulfilled' && Array.isArray(imdbList.value)) {
        imdbList.value.forEach((entry) => {
          if (entry.i?.imageUrl) {
            pushUniqueCover(allCovers, {
              title: entry.l || query,
              url: entry.i.imageUrl.replace(/\._V1_.*?\./, '._V1_SX600.'),
              source: 'IMDb',
              label: `${entry.l || 'IMDb'}${entry.y ? ' (' + entry.y + ')' : ''}`
            });
          }
        });
      }

      if (tvmazeRes.status === 'fulfilled' && Array.isArray(tvmazeRes.value)) {
        tvmazeRes.value.slice(0, 4).forEach((entry) => {
          const show = entry.show;
          const img = show?.image?.original || show?.image?.medium;
          if (img) {
            pushUniqueCover(allCovers, {
              title: show.name,
              url: img,
              source: 'TVMaze',
              label: `${show.name} (${(show.premiered || '').slice(0, 4)})`
            });
          }
        });
      }

      if (wikiRes.status === 'fulfilled' && wikiRes.value?.query?.pages) {
        Object.values(wikiRes.value.query.pages).forEach((pg) => {
          const imgUrl = pg.imageinfo?.[0]?.url;
          if (imgUrl && /\.(jpg|jpeg|png|webp)$/i.test(imgUrl)) {
            pushUniqueCover(allCovers, {
              title: query,
              url: imgUrl,
              source: 'Wikimedia',
              label: (pg.title || 'Póster Clásico').replace('File:', '')
            });
          }
        });
      }
    } else if (format === 'series') {
      const [tvmazeRes, tvSeasonsRes, imdbList] = await Promise.allSettled([
        fetch(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(query)}`).then((r) => r.json()),
        fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(query)}&entity=tvSeason&limit=24`).then((r) => r.json()),
        fetchImdbPublicSuggestions(query)
      ]);

      if (tvmazeRes.status === 'fulfilled' && Array.isArray(tvmazeRes.value)) {
        const topShows = tvmazeRes.value.slice(0, 4);
        topShows.forEach((entry) => {
          const show = entry.show;
          const img = show?.image?.original || show?.image?.medium;
          if (img) {
            pushUniqueCover(allCovers, {
              title: show.name,
              url: img,
              source: 'TVMaze Galería',
              label: `${show.name} (${(show.premiered || '').slice(0, 4)})`
            });
          }
        });

        const galleryResults = await Promise.allSettled(
          topShows.map((entry) =>
            fetch(`https://api.tvmaze.com/shows/${entry.show.id}/images`)
              .then((r) => r.json())
              .then((imgs) => ({ imgs, name: entry.show.name }))
          )
        );
        galleryResults.forEach((res) => {
          if (res.status === 'fulfilled' && Array.isArray(res.value.imgs)) {
            res.value.imgs.filter((i) => i.type === 'poster' || !i.type).slice(0, 14).forEach((imgObj, idx) => {
              const hi = imgObj.resolutions?.original?.url || imgObj.resolutions?.medium?.url;
              if (hi) {
                pushUniqueCover(allCovers, {
                  title: res.value.name,
                  url: hi,
                  source: 'TVMaze Galería',
                  label: `${res.value.name} · Póster #${idx + 1}`
                });
              }
            });
          }
        });
      }

      if (tvSeasonsRes.status === 'fulfilled' && Array.isArray(tvSeasonsRes.value?.results)) {
        tvSeasonsRes.value.results.forEach((item) => {
          if (item.artworkUrl100) {
            pushUniqueCover(allCovers, {
              title: item.collectionName || item.trackName || query,
              url: item.artworkUrl100.replace('100x100bb', '1000x1000bb'),
              source: 'iTunes HD',
              label: item.collectionName || 'Temporada TV'
            });
          }
        });
      }

      if (imdbList.status === 'fulfilled' && Array.isArray(imdbList.value)) {
        imdbList.value.forEach((entry) => {
          if (entry.i?.imageUrl) {
            pushUniqueCover(allCovers, {
              title: entry.l || query,
              url: entry.i.imageUrl.replace(/\._V1_.*?\./, '._V1_SX600.'),
              source: 'IMDb',
              label: `${entry.l || 'Serie'}${entry.y ? ' (' + entry.y + ')' : ''}`
            });
          }
        });
      }
    } else if (format === 'anime' || format === 'comics') {
      const isAnime = format === 'anime';
      const anilistMediaType = isAnime ? 'ANIME' : 'MANGA';
      const endpoint = isAnime ? 'anime' : 'manga';

      const graphqlQuery = `
        query ($search: String, $type: MediaType) {
          Page(page: 1, perPage: 18) {
            media(search: $search, type: $type) {
              id
              title { romaji english }
              startDate { year }
              coverImage { extraLarge large }
            }
          }
        }
      `;

      const tasks = [
        fetch('https://graphql.anilist.co', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ query: graphqlQuery, variables: { search: query, type: anilistMediaType } })
        }).then((r) => r.json()),
        fetch(`https://api.jikan.moe/v4/${endpoint}?q=${encodeURIComponent(query)}&limit=14`).then((r) => r.json()),
        fetch(`https://kitsu.io/api/edge/${endpoint}?filter[text]=${encodeURIComponent(query)}&page[limit]=16`).then((r) => r.json())
      ];

      if (!isAnime) {
        tasks.push(
          fetch(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(query + ' subject:comics')}&maxResults=18`).then((r) => r.json()),
          fetch(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(query)}&maxResults=14`).then((r) => r.json()),
          fetch(`https://openlibrary.org/search.json?q=${encodeURIComponent(query)}&limit=12`).then((r) => r.json())
        );
      }

      const results = await Promise.allSettled(tasks);
      const [aniRes, jikanRes, kitsuRes, gbComicsSub, gbComicsGen, olComics] = results;

      if (aniRes?.status === 'fulfilled' && Array.isArray(aniRes.value?.data?.Page?.media)) {
        aniRes.value.data.Page.media.forEach((m) => {
          const title = m.title?.english || m.title?.romaji || query;
          const img = m.coverImage?.extraLarge || m.coverImage?.large;
          if (img) {
            pushUniqueCover(allCovers, {
              title,
              url: img,
              source: 'AniList HD',
              label: `${title}${m.startDate?.year ? ' (' + m.startDate.year + ')' : ''}`
            });
          }
        });
      }

      if (jikanRes?.status === 'fulfilled' && Array.isArray(jikanRes.value?.data)) {
        const entries = jikanRes.value.data;
        entries.forEach((entry) => {
          const imgUrl = entry.images?.jpg?.large_image_url || entry.images?.jpg?.image_url;
          if (imgUrl) {
            pushUniqueCover(allCovers, {
              title: entry.title,
              url: imgUrl,
              source: 'MAL Galería',
              label: `${entry.title} (${entry.type || 'MAL'})`
            });
          }
        });

        const picResults = await Promise.allSettled(
          entries.slice(0, 3).map((e) =>
            fetch(`https://api.jikan.moe/v4/${endpoint}/${e.mal_id}/pictures`)
              .then((r) => r.json())
              .then((d) => ({ data: d.data, title: e.title }))
          )
        );
        picResults.forEach((pRes) => {
          if (pRes.status === 'fulfilled' && Array.isArray(pRes.value.data)) {
            pRes.value.data.slice(0, 10).forEach((pic, idx) => {
              const url = pic.jpg?.large_image_url || pic.jpg?.image_url;
              if (url) {
                pushUniqueCover(allCovers, {
                  title: pRes.value.title,
                  url,
                  source: 'MAL Galería',
                  label: `${pRes.value.title} · Arte #${idx + 1}`
                });
              }
            });
          }
        });
      }

      if (kitsuRes?.status === 'fulfilled' && Array.isArray(kitsuRes.value?.data)) {
        kitsuRes.value.data.forEach((k) => {
          const attr = k.attributes || {};
          const title = attr.canonicalTitle || attr.titles?.en || attr.titles?.en_jp || query;
          const img = attr.posterImage?.original || attr.posterImage?.large || attr.posterImage?.medium;
          if (img) {
            pushUniqueCover(allCovers, {
              title,
              url: img,
              source: 'Kitsu HD',
              label: `${title}${attr.startDate ? ' (' + attr.startDate.slice(0, 4) + ')' : ''}`
            });
          }
        });
      }

      [gbComicsSub, gbComicsGen].forEach((gbSrc) => {
        if (gbSrc?.status === 'fulfilled' && Array.isArray(gbSrc.value?.items)) {
          gbSrc.value.items.forEach((item) => {
            const info = item.volumeInfo || {};
            const links = info.imageLinks || {};
            const raw = links.extraLarge || links.large || links.medium || links.thumbnail;
            if (raw) {
              pushUniqueCover(allCovers, {
                title: info.title || query,
                url: raw.replace('http://', 'https://').replace('&edge=curl', ''),
                source: 'Google Books',
                label: info.title || 'Volumen / Tomo'
              });
            }
          });
        }
      });

      if (olComics?.status === 'fulfilled' && Array.isArray(olComics.value?.docs)) {
        olComics.value.docs.forEach((doc) => {
          if (doc.cover_i) {
            pushUniqueCover(allCovers, {
              title: doc.title || query,
              url: `https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg`,
              source: 'OpenLibrary',
              label: doc.title || 'Edición Impresa'
            });
          }
        });
      }
    }
  } catch (err) {
    console.warn('Error parcial en búsqueda multi-portada:', err);
  }

  if (loadingEl) loadingEl.classList.add('hidden');
  renderCoverPickerResults(query, allCovers, true);
}

function renderCoverPickerResults(query, coversList, resetRaw = true) {
  const resultsArea = document.getElementById('search-results-area');
  if (!resultsArea) return;

  if (resetRaw) {
    const fallback1 = createStylizedOfflinePoster(query, 'Edición Coleccionista', '#1e293b', '#0f172a', '#00e054', '✦');
    const fallback2 = createStylizedOfflinePoster(query, 'Edición Clásica', '#2b0912', '#0d0407', '#ff8000', '❖');
    searchCtx.rawCovers = [
      ...coversList,
      { title: query, url: fallback1, source: 'Minimalista', label: 'Arte Minimalista Verde' },
      { title: query, url: fallback2, source: 'Minimalista', label: 'Arte Clásico Nocturno' }
    ];
  }

  const fullList = searchCtx.rawCovers;
  const sourcesCount = {};
  fullList.forEach((c) => { sourcesCount[c.source] = (sourcesCount[c.source] || 0) + 1; });

  searchCtx.displayedCovers = searchCtx.sourceFilter === 'ALL'
    ? fullList
    : fullList.filter((c) => c.source === searchCtx.sourceFilter);

  const currentCustomTitle = document.getElementById('selected-work-custom-title')?.value;
  const defaultTitle = currentCustomTitle || fullList[0]?.title || query;

  resultsArea.innerHTML = `
    <div class="space-y-2.5 pb-2 border-b border-lb-border">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 class="text-xs sm:text-sm font-extrabold text-white">
            Portadas encontradas (${fullList.length}) — Elige tu favorita
          </h3>
          <p class="text-[11px] text-lb-text">Filtra por fuente o toca cualquier carátula para comprimirla y guardarla offline.</p>
        </div>
        <div class="flex items-center gap-1.5">
          <label class="text-[11px] text-lb-text whitespace-nowrap">Título:</label>
          <input id="selected-work-custom-title" type="text" value="${esc(defaultTitle)}"
                 class="px-2.5 py-1 rounded-lg bg-[#14181c] border border-lb-border text-white text-xs font-bold focus:outline-none focus:border-lb-green w-full sm:w-56" />
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-1.5">
        <button type="button" onclick="ShelfSearch.filterSource('ALL')"
                class="px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${searchCtx.sourceFilter === 'ALL' ? 'bg-lb-green text-black' : 'bg-lb-elevated text-lb-text hover:text-white'}">
          Todas (${fullList.length})
        </button>
        ${Object.entries(sourcesCount).map(([srcName, cnt]) => `
          <button type="button" onclick="ShelfSearch.filterSource('${escJsAttr(srcName)}')"
                  class="px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${searchCtx.sourceFilter === srcName ? 'bg-lb-blue text-black font-bold' : 'bg-lb-elevated text-lb-text hover:text-white'}">
            ${esc(srcName)} (${cnt})
          </button>
        `).join('')}
      </div>
    </div>

    <div class="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2.5 sm:gap-3 pt-1">
      ${searchCtx.displayedCovers.map((c, idx) => `
        <div class="group flex flex-col gap-1 min-w-0">
          <div onclick="ShelfSearch.pickCover(${idx})" class="poster-card interactive-poster cursor-pointer">
            <img src="${c.url}" alt="${esc(c.title)}" loading="lazy"
                 onerror="this.closest('.group').style.display='none'" />
            <span class="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/80 text-[9px] font-extrabold text-lb-green border border-white/10">
              ${esc(c.source)}
            </span>
            <div class="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center p-2 text-center">
              <span class="px-2.5 py-1.5 rounded-xl bg-lb-green text-black font-extrabold text-[11px] shadow-lg">
                Elegir Portada
              </span>
            </div>
          </div>
          <span class="text-[10px] text-lb-text truncate px-0.5" title="${esc(c.label)}">${esc(c.label)}</span>
        </div>
      `).join('')}
    </div>
  `;
}

async function finalizeSavingWork(title, format, coverData) {
  if (searchCtx.reselectItemId) {
    const existing = getWorkById(searchCtx.reselectItemId);
    if (existing) {
      existing.coverData = coverData;
      await saveStateToDB();
      const targetId = existing.id;
      closeSearchModal();
      window.App?.refreshCurrentView?.();
      openDetailsModal(targetId);
      showToast('Portada actualizada y guardada offline');
      return;
    }
  }

  const newItem = {
    id: uid('item'),
    title,
    format,
    coverData,
    status: 'backlog',
    rating: 0,
    date: new Date().toISOString().slice(0, 10),
    gotyYear: '',
    consumptionYear: '',
    platform: '',
    version: '',
    notes: '',
    extras: [],
    characters: [],
    createdAt: Date.now()
  };

  appState.items.unshift(newItem);

  if (searchCtx.targetFranchiseId) {
    const fr = (appState.settings?.franchiseHubV3?.list || []).find((f) => f.id === searchCtx.targetFranchiseId);
    if (fr && !fr.entries.some((e) => e.itemId === newItem.id)) {
      const nextOrder = fr.entries.length + 1;
      fr.entries.push({
        entryId: uid('fre'),
        itemId: newItem.id,
        releaseDate: '',
        releaseOrder: nextOrder,
        chronoOrder: nextOrder,
        branch: '',
        canonStatus: 'main',
        editionRule: 'standard',
        replayReasons: [],
        segmentRange: '',
        bridgeNote: '',
        platformNote: '',
        manualDone: false
      });
      syncFranchiseMirrors();
    }
  }

  await saveStateToDB();
  closeSearchModal();
  window.App?.refreshCurrentView?.();
  showToast(`"${title}" guardada en tu estantería`);
  openDetailsModal(newItem.id);
}

export const ShelfSearch = {
  open: openSearchModal,
  close: closeSearchModal,
  execute: executeMediaSearch,

  quickDemo(format, query) {
    const fmtSel = document.getElementById('search-format-select');
    const qInp = document.getElementById('search-query-input');
    if (fmtSel) fmtSel.value = format;
    if (qInp) qInp.value = query;
    executeMediaSearch();
  },

  toggleManualBox() {
    const box = document.getElementById('manual-cover-box');
    if (!box) return;
    box.classList.toggle('hidden');
    const q = (document.getElementById('search-query-input')?.value || '').trim();
    const titleInp = document.getElementById('manual-title-input');
    if (q && titleInp && !titleInp.value) titleInp.value = q;
  },

  filterSource(sourceKey) {
    searchCtx.sourceFilter = sourceKey;
    const q = (document.getElementById('search-query-input')?.value || '').trim();
    renderCoverPickerResults(q, searchCtx.rawCovers, false);
  },

  async pickCover(idx) {
    const chosen = searchCtx.displayedCovers[idx];
    if (!chosen) return;
    const customTitle = (document.getElementById('selected-work-custom-title')?.value || '').trim();
    const finalTitle = customTitle || chosen.title;
    const format = document.getElementById('search-format-select')?.value || 'videojuegos';

    const loadingEl = document.getElementById('search-loading');
    if (loadingEl) {
      loadingEl.classList.remove('hidden');
      document.getElementById('search-loading-text').textContent = 'Comprimiendo y guardando portada en memoria offline...';
    }

    const offlineBase64 = await convertUrlToOfflineBase64(chosen.url);
    if (loadingEl) loadingEl.classList.add('hidden');
    await finalizeSavingWork(finalTitle, format, offlineBase64);
  },

  async saveManualUrl() {
    const url = (document.getElementById('manual-url-input')?.value || '').trim();
    const title =
      (document.getElementById('manual-title-input')?.value || '').trim() ||
      (document.getElementById('search-query-input')?.value || '').trim() ||
      'Nueva Obra';
    const format = document.getElementById('search-format-select')?.value || 'videojuegos';

    if (!url) {
      showToast('Pega primero un enlace de imagen válido.', 'info');
      return;
    }
    const offlineBase64 = await convertUrlToOfflineBase64(url);
    await finalizeSavingWork(title, format, offlineBase64);
  },

  uploadLocal(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    const title =
      (document.getElementById('manual-title-input')?.value || '').trim() ||
      (document.getElementById('search-query-input')?.value || '').trim() ||
      file.name.replace(/\.[^/.]+$/, '');
    const format = document.getElementById('search-format-select')?.value || 'videojuegos';

    const reader = new FileReader();
    reader.onload = async (e) => {
      const compressed = await convertUrlToOfflineBase64(e.target.result);
      await finalizeSavingWork(title, format, compressed);
    };
    reader.readAsDataURL(file);
  }
};

window.ShelfSearch = ShelfSearch;
