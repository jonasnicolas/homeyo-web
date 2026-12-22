// Homeyo Web W1 + Nuvio-spec shell/hero/rails.
// Backend: the live homeyo Supabase project. The anon key is a public client
// key, shipped in the app by design; RLS limits every row to its owner.
const SUPABASE_URL = "https://ublxhppdzyxqdzuwqpke.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVibHhocHBkenl4cWR6dXdxcGtlIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzNzY5NDUsImV4cCI6MjExMTk1Mjk0NX0.b_bSg-f-I_800QUChdKCdIknY1mGaoIbVlYp2EIAJVk";

const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const $ = (id) => document.getElementById(id);
const authView = $("auth-view"), appView = $("app-view");
const homeStatus = $("home-status"), catalogsEl = $("catalogs");
const addonsList = $("addons-list"), cwEl = $("continue-watching");

let session = null;
let addons = [];
let currentMeta = null;
let currentPlay = null;
let hls = null;
let lastProgressWrite = 0;
let heroSet = false;
let heroItem = null;

/* ---------------- Navigation (Legacy sidebar order, DESIGN-SPEC §6c) ---------------- */
const ICONS = {
  home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-3.8-3.8"/>',
  library: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 9h18M7 5v14M17 5v14"/>',
  livetv: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 3l4 4 4-4"/>',
  sports: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z"/><path d="M7 6H4a2 2 0 0 0 0 4h3M17 6h3a2 2 0 0 1 0 4h-3"/>',
  onetube: '<circle cx="12" cy="12" r="9"/><path d="M10 8.5l6 3.5-6 3.5z" fill="currentColor" stroke="none"/>',
  music: '<path d="M9 18V6l10-2v11"/><circle cx="7" cy="18" r="2.5"/><circle cx="17" cy="15" r="2.5"/>',
  settings: '<path d="M4 8h9M19 8h1M4 16h3M11 16h9"/><circle cx="16" cy="8" r="2.4"/><circle cx="8" cy="16" r="2.4"/>'
};
function icon(name){
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + ICONS[name] + "</svg>";
}
const NAV = [
  { id: "home", label: "Home", icon: "home" },
  { id: "search", label: "Search", icon: "search" },
  { id: "library", label: "Library", icon: "library" },
  { id: "livetv", label: "Live TV", icon: "livetv" },
  { id: "sports", label: "Sports", icon: "sports" },
  { divider: true },
  { id: "onetube", label: "OneTube", icon: "onetube" },
  { id: "music", label: "Music", icon: "music" }
];
const NAV_BOTTOM = [{ id: "settings", label: "Settings", icon: "settings" }];
/* Phone bottom bar: the spec's 5 plus Search, Library and Sports, which
   have no other entry point on a phone (Jonas flagged missing items
   2026-12-20). 8 items is tight but they flex. */
const BAR = ["home", "search", "library", "livetv", "sports", "onetube", "music", "settings"];

function navButton(item, cls){
  const b = document.createElement("button");
  b.className = cls; b.type = "button"; b.dataset.nav = item.id;
  b.title = item.label; b.setAttribute("aria-label", item.label);
  b.innerHTML = icon(item.icon) + (cls === "bar-item" ? "<span>" + item.label + "</span>" : "");
  b.addEventListener("click", () => showSection(item.id));
  return b;
}
function buildNav(){
  const rail = $("rail-items"); rail.innerHTML = "";
  for (const item of NAV){
    if (item.divider){ const d = document.createElement("div"); d.className = "rail-divider"; rail.appendChild(d); continue; }
    rail.appendChild(navButton(item, "rail-item"));
  }
  const rb = $("rail-bottom"); rb.innerHTML = "";
  for (const item of NAV_BOTTOM) rb.appendChild(navButton(item, "rail-item"));
  const bar = $("bottombar"); bar.innerHTML = "";
  for (const id of BAR){
    const item = [...NAV, ...NAV_BOTTOM].find(n => n.id === id);
    if (item) bar.appendChild(navButton(item, "bar-item"));
  }
}
function showSection(id){
  document.querySelectorAll("[data-nav]").forEach(el => el.classList.toggle("selected", el.dataset.nav === id));
  $("section-home").hidden = id !== "home";
  $("section-settings").hidden = id !== "settings";
  if (id === "settings") initPluginsTorBox();
  $("section-livetv").hidden = id !== "livetv";
  if (id === "livetv") initLiveTV();
  $("section-onetube").hidden = id !== "onetube";
  if (id === "onetube") initOneTube();
  $("section-sports").hidden = id !== "sports";
  spActive = id === "sports";
  if (id === "sports") initSports();
  $("section-music").hidden = id !== "music";
  if (id === "music") initMusic();
  $("section-search").hidden = id !== "search";
  if (id === "search") initSearch();
  $("section-library").hidden = id !== "library";
  if (id === "library") libLoad();
  const other = $("section-other");
  if (id !== "home" && id !== "settings" && id !== "livetv" && id !== "onetube" && id !== "sports" && id !== "music" && id !== "search" && id !== "library"){
    const item = NAV.find(n => n.id === id);
    other.hidden = false;
    $("other-title").textContent = item ? item.label : "";
    $("other-text").textContent = item ? item.phase : "";
  } else other.hidden = true;
  window.scrollTo(0, 0);
}

/* ---------------- Addon plumbing ---------------- */
function showAuthError(msg){
  const el = $("auth-error"); el.textContent = msg || ""; el.hidden = !msg;
}
async function fetchJSON(url, timeoutMs = 15000){
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}
// Stored URLs are not always clean: one of Jonas's carries a trailing "%60"
// (an encoded backtick pasted in the iOS app). Sanitize instead of crashing:
// cut everything after "manifest.json" except a real query string.
function parseAddonUrl(raw){
  let u = String(raw || "").trim();
  const idx = u.indexOf("manifest.json");
  if (idx === -1){
    const base = u.replace(/\/?$/, "/");
    return { manifestUrl: base + "manifest.json", base, query: "" };
  }
  const base = u.slice(0, idx);
  const rest = u.slice(idx + "manifest.json".length);
  const query = rest.startsWith("?") ? rest : "";
  return { manifestUrl: base + "manifest.json" + query, base, query };
}
function endpoint(addon, path){ return addon.base + path + addon.query; }
function resourceNames(manifest){
  if (!manifest || !Array.isArray(manifest.resources)) return [];
  return manifest.resources.map(r => typeof r === "string" ? r : r.name);
}
function supports(manifest, name){ return resourceNames(manifest).includes(name); }

let loadInProgress = false;
async function loadAddons(){
  if (loadInProgress) return;
  loadInProgress = true;
  try { await loadAddonsInner(); }
  catch (e){ homeStatus.textContent = "Something went wrong loading your addons: " + (e.message || e); }
  finally { loadInProgress = false; }
}
async function loadAddonsInner(){
  homeStatus.textContent = "Loading your addons…";
  addonsList.innerHTML = ""; catalogsEl.innerHTML = ""; cwEl.innerHTML = "";
  heroSet = false; $("hero").hidden = true;
  const { data, error } = await client.from("addons").select("*").order("position", { ascending: true });
  if (error){ homeStatus.textContent = "Could not load addons: " + error.message; return; }
  addonRows = data || [];
  const rows = addonRows.filter(r => r.enabled !== false);
  addons = rows.map(r => ({ url: r.url, ...parseAddonUrl(r.url), manifest: null, manifestError: "" }));

  if (!addons.length){
    homeStatus.textContent = addonRows.length
      ? "All your addons are disabled. Re-enable one in Settings."
      : "No addons on this account yet. Add one below in Settings, Addons.";
    renderAddonManager();
    return;
  }

  await Promise.all(addons.map(async (a) => {
    try {
      a.manifest = await fetchJSON(a.manifestUrl);
    } catch (e) {
      a.manifestError = e.message || "fetch failed";
    }
  }));

  homeStatus.textContent = "";
  renderAddonManager();
  await loadContinueWatching();
  await loadCatalogs();
}

/* ---------------- Addon manager (Settings) ----------------
   The addons table is the account's source of truth, shared with the
   native app: add, remove and enable/disable here sync everywhere. */
let addonRows = [];
function renderAddonManager(){
  addonsList.innerHTML = "";
  for (const r of addonRows){
    const a = addons.find(x => x.url === r.url);
    const li = document.createElement("li");
    const nameEl = document.createElement("div"); nameEl.className = "name";
    nameEl.textContent = (a && a.manifest && a.manifest.name) || r.url;
    const urlEl = document.createElement("div"); urlEl.className = "url";
    if (r.enabled === false) urlEl.textContent = "Disabled · " + r.url;
    else if (a && a.manifest) urlEl.textContent = (a.manifest.version ? "v" + a.manifest.version + " · " : "") + r.url;
    else if (a && a.manifestError) urlEl.textContent = "Manifest could not be read (" + a.manifestError + "). It may block browser access.";
    else urlEl.textContent = r.url;
    li.appendChild(nameEl); li.appendChild(urlEl);
    const row = document.createElement("div"); row.className = "pl-actions";
    const tog = document.createElement("button");
    tog.className = "btn btn-ghost"; tog.type = "button";
    tog.textContent = r.enabled === false ? "Enable" : "Disable";
    tog.addEventListener("click", async () => {
      tog.disabled = true;
      await client.from("addons").update({ enabled: r.enabled === false }).eq("user_id", await w6UserId()).eq("url", r.url);
      loadAddons();
    });
    const del = document.createElement("button");
    del.className = "btn btn-ghost"; del.type = "button"; del.textContent = "Remove";
    del.addEventListener("click", async () => {
      if (!window.confirm("Remove this addon from your account? It will disappear from the native app too.")) return;
      await client.from("addons").delete().eq("user_id", await w6UserId()).eq("url", r.url);
      loadAddons();
    });
    row.appendChild(tog); row.appendChild(del); li.appendChild(row);
    addonsList.appendChild(li);
  }
}
async function adAddAddon(e){
  e.preventDefault();
  const err = $("ad-error"), status = $("ad-status");
  err.hidden = true; status.textContent = "";
  const url = $("ad-url").value.trim();
  if (!url || !/^https?:\/\//i.test(url)){ err.textContent = "Paste the addon's manifest URL (or its base URL)."; err.hidden = false; return; }
  const uid = await w6UserId();
  if (!uid) return;
  const pos = addonRows.reduce((m, r) => Math.max(m, r.position || 0), 0) + 1;
  const { error } = await client.from("addons").insert({ user_id: uid, url, position: pos, enabled: true });
  if (error){ err.textContent = "Could not add it: " + error.message; err.hidden = false; return; }
  $("ad-url").value = "";
  status.textContent = "Added. It is live here now and syncs to the native app.";
  loadAddons();
}

/* ---------------- Hero (Modern home §7b) ---------------- */
function setHero(item){
  if (heroSet || !item || !(item.background || item.poster)) return;
  heroSet = true; heroItem = item;
  const hero = $("hero"); hero.hidden = false;
  $("hero-img").src = item.background || item.poster || "";
  $("hero-title").textContent = item.name || "";
  const meta = $("hero-meta"); meta.innerHTML = "";
  for (const v of [item.releaseInfo || item.year, item.imdbRating ? "★ " + item.imdbRating : "", item.type === "series" ? "Series" : item.type === "movie" ? "Movie" : ""].filter(Boolean)){
    const c = document.createElement("span"); c.className = "chip"; c.textContent = v; meta.appendChild(c);
  }
  $("hero-desc").textContent = item.description || "";
}
$("hero").addEventListener("click", () => { if (heroItem) openDetail(heroItem.type, heroItem.id); });

/* ---------------- Home rails (§7c) ---------------- */
function fmtTime(ms){
  if (!ms) return "";
  const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
  return h ? h + ":" + String(m).padStart(2, "0") + ":" + String(ss).padStart(2, "0")
           : m + ":" + String(ss).padStart(2, "0");
}
function railSection(title){
  const section = document.createElement("div"); section.className = "rail-section";
  const h = document.createElement("h2"); h.textContent = title;
  const rail = document.createElement("div"); rail.className = "rail";
  section.appendChild(h); section.appendChild(rail);
  return { section, rail };
}
function posterCard(meta){
  const b = document.createElement("button");
  b.className = "poster-card"; b.type = "button";
  const thumb = document.createElement("div"); thumb.className = "thumb";
  const img = document.createElement("img");
  img.loading = "lazy"; img.alt = meta.name || ""; img.src = meta.poster || "";
  thumb.appendChild(img);
  const t = document.createElement("div"); t.className = "t"; t.textContent = meta.name || "";
  const y = document.createElement("div"); y.className = "y"; y.textContent = meta.year || meta.releaseInfo || "";
  b.appendChild(thumb); b.appendChild(t); b.appendChild(y);
  b.addEventListener("click", () => openDetail(meta.type, meta.id));
  return b;
}
function cwCard(row){
  const b = document.createElement("button");
  b.className = "cw-card"; b.type = "button";
  const thumb = document.createElement("div"); thumb.className = "thumb";
  const img = document.createElement("img");
  img.loading = "lazy"; img.alt = row.name || ""; img.src = row.background || row.poster || "";
  thumb.appendChild(img);
  if (row.duration_ms){
    const prog = document.createElement("div"); prog.className = "prog";
    const fill = document.createElement("i");
    fill.style.width = Math.min(100, Math.round(100 * (row.position_ms || 0) / row.duration_ms)) + "%";
    prog.appendChild(fill); thumb.appendChild(prog);
  }
  const t = document.createElement("div"); t.className = "t"; t.textContent = row.name || "";
  const bits = [];
  if (row.season && row.episode) bits.push("S" + row.season + " E" + row.episode);
  if (row.duration_ms) bits.push(fmtTime(row.position_ms) + " / " + fmtTime(row.duration_ms));
  const y = document.createElement("div"); y.className = "y"; y.textContent = bits.join(" · ");
  b.appendChild(thumb); b.appendChild(t); b.appendChild(y);
  b.addEventListener("click", () => openDetail(row.content_type, row.content_id));
  return b;
}
async function loadContinueWatching(){
  cwEl.innerHTML = "";
  const { data, error } = await client.from("watch_progress")
    .select("*").order("last_watched", { ascending: false }).limit(20);
  if (error || !data || !data.length) return;
  const { section, rail } = railSection("Continue Watching");
  for (const row of data) rail.appendChild(cwCard(row));
  cwEl.appendChild(section);
  setHero({ id: data[0].content_id, type: data[0].content_type, name: data[0].name,
            poster: data[0].poster, background: data[0].background });
}
async function loadCatalogs(){
  catalogsEl.innerHTML = "";
  for (const a of addons){
    if (!a.manifest || !Array.isArray(a.manifest.catalogs)) continue;
    for (const cat of a.manifest.catalogs){
      if (!["movie", "series"].includes(cat.type)) continue;
      const extra = Array.isArray(cat.extra) ? cat.extra : [];
      if (extra.some(e => e.isRequired)) continue;
      const { section, rail } = railSection((cat.name || cat.id) + " · " + (a.manifest.name || ""));
      rail.innerHTML = '<span class="muted">Loading…</span>';
      catalogsEl.appendChild(section);
      try {
        const data = await fetchJSON(endpoint(a, "catalog/" + cat.type + "/" + encodeURIComponent(cat.id) + ".json"));
        rail.innerHTML = "";
        const metas = (data && data.metas) || [];
        if (!metas.length){ rail.innerHTML = '<span class="muted">No titles returned.</span>'; continue; }
        for (const meta of metas) rail.appendChild(posterCard({ ...meta, type: meta.type || cat.type }));
        setHero({ ...metas[0], type: metas[0].type || cat.type });
      } catch (e) {
        rail.innerHTML = "";
        const s = document.createElement("span"); s.className = "muted";
        s.textContent = "This catalog could not be loaded in the browser (" + (e.message || "blocked") + ").";
        rail.appendChild(s);
      }
    }
  }
}

/* ---------------- Detail / streams / player ---------------- */
function showView(name){
  $("home-view").hidden = name !== "home";
  $("hero").hidden = name !== "home" || !heroSet;
  $("detail-view").hidden = name !== "detail";
  $("streams-view").hidden = name !== "streams";
}
async function openDetail(type, id){
  showSection("home"); showView("detail");
  const body = $("detail-body");
  body.innerHTML = '<p class="muted">Loading details…</p>';
  let meta = null;
  for (const a of addons){
    if (!a.manifest || !supports(a.manifest, "meta")) continue;
    try {
      const data = await fetchJSON(endpoint(a, "meta/" + type + "/" + encodeURIComponent(id) + ".json"));
      if (data && data.meta && data.meta.name){ meta = data.meta; break; }
    } catch (e) { /* try next addon */ }
  }
  if (!meta){ body.innerHTML = '<p class="muted">No addon returned details for this title.</p>'; return; }
  currentMeta = { meta, type, id };
  renderDetail(meta, type);
}
function renderDetail(meta, type){
  const body = $("detail-body"); body.innerHTML = "";
  const hero = document.createElement("div"); hero.className = "detail-hero";
  const img = document.createElement("img"); img.className = "poster"; img.src = meta.poster || ""; img.alt = meta.name || "";
  const info = document.createElement("div"); info.className = "detail-meta";
  const h = document.createElement("h1"); h.textContent = meta.name || "";
  info.appendChild(h);
  const chips = document.createElement("div");
  for (const v of [meta.releaseInfo || meta.year, meta.imdbRating ? "★ " + meta.imdbRating : "", meta.runtime, ...(meta.genres || [])].filter(Boolean)){
    const c = document.createElement("span"); c.className = "chip"; c.textContent = v; chips.appendChild(c);
  }
  info.appendChild(chips);
  if (meta.description){
    const p = document.createElement("p"); p.textContent = meta.description; info.appendChild(p);
  }
  hero.appendChild(img); hero.appendChild(info); body.appendChild(hero);
  libAttachButton(info, meta, type);

  if (type === "movie" || !Array.isArray(meta.videos) || !meta.videos.length){
    const btn = document.createElement("button");
    btn.className = "btn btn-primary"; btn.type = "button"; btn.textContent = "Find streams";
    btn.addEventListener("click", () => openStreams(type, meta.id, { name: meta.name, poster: meta.poster, background: meta.background }));
    info.appendChild(btn);
  } else {
    const seasons = [...new Set(meta.videos.map(v => v.season || 1))].sort((x, y) => x - y);
    for (const season of seasons){
      const sh = document.createElement("h2"); sh.textContent = "Season " + season; sh.style.marginTop = "24px"; body.appendChild(sh);
      const list = document.createElement("div"); list.className = "episodes";
      for (const v of meta.videos.filter(v => (v.season || 1) === season)){
        const b = document.createElement("button");
        b.className = "stream-item"; b.type = "button";
        const n = document.createElement("div"); n.className = "name";
        n.textContent = (v.episode ? "E" + v.episode + " · " : "") + (v.title || v.name || "");
        b.appendChild(n);
        if (v.overview){ const d = document.createElement("div"); d.className = "title"; d.textContent = v.overview; b.appendChild(d); }
        b.addEventListener("click", () => openStreams(type, v.id, {
          name: meta.name, poster: meta.poster, background: meta.background,
          season: v.season, episode: v.episode
        }));
        list.appendChild(b);
      }
      body.appendChild(list);
    }
  }
}
async function openStreams(type, videoId, ctx){
  showView("streams");
  $("streams-title").textContent = ctx.name || "";
  const status = $("streams-status"), list = $("streams-list");
  status.textContent = "Finding streams…"; list.innerHTML = "";
  let found = 0, blocked = 0;
  await Promise.all(addons.map(async (a) => {
    if (!a.manifest || !supports(a.manifest, "stream")) return;
    try {
      const data = await fetchJSON(endpoint(a, "stream/" + type + "/" + encodeURIComponent(videoId) + ".json"), 20000);
      for (const s of (data && data.streams) || []){
        found++;
        const li = document.createElement("li");
        const b = document.createElement("button");
        b.className = "stream-item"; b.type = "button";
        const n = document.createElement("div"); n.className = "name";
        n.textContent = (a.manifest.name || "") + (s.name ? " · " + s.name : "");
        b.appendChild(n);
        if (s.title || s.description){ const t = document.createElement("div"); t.className = "title"; t.textContent = s.title || s.description; b.appendChild(t); }
        b.addEventListener("click", () => playStream(s, { type, videoId, contentId: currentMeta ? currentMeta.id : videoId, ...ctx }));
        li.appendChild(b); list.appendChild(li);
      }
    } catch (e) { blocked++; }
  }));
  status.textContent = found ? found + (found === 1 ? " stream" : " streams")
    : "No streams found." + (blocked ? " Some addons blocked browser access." : "");
}
function playerNote(msg){
  const el = $("player-note"); el.textContent = msg || ""; el.hidden = !msg;
}
async function playStream(s, ctx){
  const overlay = $("player-overlay"), video = $("player");
  if (hls){ hls.destroy(); hls = null; }
  /* A live channel may be sitting in the corner mini player on this same
     overlay; a VOD stream always takes the fullscreen player back. */
  overlay.classList.remove("mini"); video.controls = true;
  liveCurrent = null; livePrev = null;
  $("player-live-tools").hidden = true; $("live-ch-btns").hidden = true;
  $("live-banner").hidden = true; $("live-list-panel").hidden = true; $("live-mini-close").hidden = true;
  $("player-close").textContent = "✕ Close";
  video.removeAttribute("src"); video.load();
  playerNote("");
  if (!s.url){
    overlay.hidden = false; $("player-title").textContent = ctx.name || "";
    playerNote(s.infoHash
      ? "This is a torrent stream with no direct link. The web version cannot play it; it needs the native app (or TorBox resolution there)."
      : "This stream has no playable link for the browser.");
    return;
  }
  if (/\.mkv(\?|#|$)/i.test(s.url) || /\bMKV\b/.test(s.title || "")){
    overlay.hidden = false; $("player-title").textContent = ctx.name || "";
    playerNote("This stream is an MKV file, which browsers cannot play. Pick another stream, or use the native app for this one.");
    return;
  }
  currentPlay = { ...ctx, userId: session.user.id };
  lastProgressWrite = 0;
  let resumeMs = 0;
  const { data } = await client.from("watch_progress").select("*")
    .eq("content_id", ctx.contentId).eq("video_id", ctx.videoId).maybeSingle();
  if (data && data.position_ms > 5000 && data.duration_ms && data.position_ms < data.duration_ms * 0.95) resumeMs = data.position_ms;
  overlay.hidden = false;
  $("player-title").textContent = ctx.name || "";
  const isHls = /\.m3u8(\?|#|$)/i.test(s.url);
  if (isHls && window.Hls && Hls.isSupported()){
    hls = new Hls(); hls.loadSource(s.url); hls.attachMedia(video);
  } else {
    video.src = s.url;
  }
  video.addEventListener("loadedmetadata", function seek(){
    video.removeEventListener("loadedmetadata", seek);
    if (resumeMs) video.currentTime = resumeMs / 1000;
  });
  video.play().catch(() => { /* user can press play */ });
}
async function writeProgress(finished){
  if (!currentPlay) return;
  const video = $("player");
  const durationMs = Math.floor((video.duration || 0) * 1000);
  const positionMs = Math.floor((video.currentTime || 0) * 1000);
  if (!durationMs) return;
  await client.from("watch_progress").upsert({
    user_id: currentPlay.userId,
    content_id: currentPlay.contentId,
    content_type: currentPlay.type,
    name: currentPlay.name || "",
    poster: currentPlay.poster || null,
    background: currentPlay.background || null,
    video_id: currentPlay.videoId,
    season: currentPlay.season || null,
    episode: currentPlay.episode || null,
    position_ms: finished ? 0 : positionMs,
    duration_ms: durationMs,
    last_watched: new Date().toISOString(),
    updated_at: new Date().toISOString()
  }, { onConflict: "user_id,content_id" });
}
$("player").addEventListener("timeupdate", () => {
  const now = Date.now();
  if (now - lastProgressWrite > 10000){ lastProgressWrite = now; writeProgress(false); }
});
$("player").addEventListener("pause", () => writeProgress(false));
$("player").addEventListener("ended", () => writeProgress(true));
$("player-close").addEventListener("click", (e) => {
  /* Live TV: Close shrinks to the corner mini player (T3/V5) instead of
     stopping; the mini player's own ✕ is the full stop. VOD stops here.
     stopPropagation matters: the overlay has a click-to-restore handler
     for mini mode, and without this the same click that minimizes would
     bubble up and instantly restore (v34 bug, found in acceptance). */
  e.stopPropagation();
  if (liveCurrent){ minimizeLivePlayer(); return; }
  stopPlayer();
});
function stopPlayer(){
  const video = $("player");
  video.pause(); writeProgress(false);
  if (hls){ hls.destroy(); hls = null; }
  const ov = $("player-overlay");
  ov.hidden = true; ov.classList.remove("mini");
  video.controls = true;
  liveCurrent = null; livePrev = null;
  $("player-live-tools").hidden = true; $("live-ch-btns").hidden = true;
  $("live-banner").hidden = true; $("live-list-panel").hidden = true; $("live-mini-close").hidden = true;
  $("player-close").textContent = "✕ Close";
  loadContinueWatching();
  if (!$("section-livetv").hidden) renderTV();
}
function minimizeLivePlayer(){
  const ov = $("player-overlay"), video = $("player");
  ov.classList.add("mini");
  video.controls = false;
  $("live-list-panel").hidden = true;
  $("live-banner").hidden = true;
  $("live-mini-close").hidden = false;
  if (!$("section-livetv").hidden){ renderTV(); if (liveCurrent) tvScrollToPlaying(); }
}
$("detail-back").addEventListener("click", () => showView("home"));
$("streams-back").addEventListener("click", () => showView(currentMeta ? "detail" : "home"));
$("reload-addons").addEventListener("click", loadAddons);

/* ---------------- Live TV (W2) ----------------
   Playlists live in this browser's localStorage (device-local for now).
   M3U: parse #EXTINF + optional x-tvg-url EPG. Xtream: get.php m3u_plus +
   xmltv.php EPG; .ts stream URLs are rewritten to .m3u8 for the browser. */
const TV_KEY = "homeyo_tv_playlists";
let tvPlaylists = [];
let tvChannels = []; // {id, name, logo, group, url}
let tvEpg = {}; // channelId -> [{start, stop, title}]
let tvLoadedFor = "";
let tvView = "list";

function tvStore(){ try { tvPlaylists = JSON.parse(localStorage.getItem(TV_KEY) || "[]"); } catch (e) { tvPlaylists = []; } }
function tvSave(){
  localStorage.setItem(TV_KEY, JSON.stringify(tvPlaylists));
  tvPush();
}
/* Playlists sync with the account (tv_playlists table, own-rows RLS),
   localStorage is only a cache. First sync uploads a device-local
   list when the account has none; after that the account copy wins. */
let tvSynced = false;
function tvRowToApp(r){
  return { kind: r.kind || "m3u", name: r.name || "", url: r.url || undefined, server: r.server || undefined,
           user: r.username || undefined, pass: r.password || undefined, epg: r.epg || undefined, account: r.account || undefined };
}
function tvAppToRow(p, uid, i){
  return { user_id: uid, name: p.name || (p.kind === "xtream" ? "Xtream" : "M3U playlist"), kind: p.kind || "m3u",
           url: p.url || null, server: p.server || null, username: p.user || null, password: p.pass || null,
           epg: p.epg || null, account: p.account || null, position: i, updated_at: new Date().toISOString() };
}
async function tvSync(){
  if (tvSynced) return;
  const uid = await w6UserId();
  if (!uid) return;
  tvSynced = true;
  try {
    const { data } = await client.from("tv_playlists").select("*").order("position", { ascending: true });
    const remote = data || [];
    if (!remote.length && tvPlaylists.length){
      for (let i = 0; i < tvPlaylists.length; i++) await client.from("tv_playlists").upsert(tvAppToRow(tvPlaylists[i], uid, i));
    } else if (remote.length){
      tvPlaylists = remote.map(tvRowToApp);
      localStorage.setItem(TV_KEY, JSON.stringify(tvPlaylists));
    }
  } catch (e) { /* cache still works offline */ }
}
let tvPushBusy = false;
async function tvPush(){
  if (tvPushBusy) return;
  const uid = await w6UserId();
  if (!uid) return;
  tvPushBusy = true;
  try {
    await client.from("tv_playlists").delete().eq("user_id", uid);
    for (let i = 0; i < tvPlaylists.length; i++) await client.from("tv_playlists").insert(tvAppToRow(tvPlaylists[i], uid, i));
    tvSynced = true;
  } catch (e) { /* cache still works offline */ }
  tvPushBusy = false;
}
function xtreamBase(p){ return String(p.server || "").replace(/\/$/, ""); }
function playlistM3uUrl(p){
  if (p.kind === "xtream") return xtreamBase(p) + "/get.php?username=" + encodeURIComponent(p.user) + "&password=" + encodeURIComponent(p.pass) + "&type=m3u_plus&output=ts";
  return p.url;
}
function playlistEpgUrl(p){
  if (p.kind === "xtream") return xtreamBase(p) + "/xmltv.php?username=" + encodeURIComponent(p.user) + "&password=" + encodeURIComponent(p.pass);
  return p.epg || "";
}
function parseM3U(text){
  const channels = [];
  let epg = "";
  const head = text.slice(0, 500);
  const m = head.match(/(?:url-tvg|x-tvg-url)="([^"]+)"/);
  if (m) epg = m[1];
  const lines = text.split(/\r?\n/);
  let cur = null;
  for (const line of lines){
    if (line.startsWith("#EXTINF")){
      const attrs = {};
      for (const am of line.matchAll(/([\w-]+)="([^"]*)"/g)) attrs[am[1]] = am[2];
      const name = line.slice(line.lastIndexOf(",") + 1).trim();
      cur = { id: attrs["tvg-id"] || name, name: name || attrs["tvg-name"] || "Channel",
              logo: attrs["tvg-logo"] || "", group: attrs["group-title"] || "Channels", url: "" };
    } else if (line.trim() && !line.startsWith("#") && cur){
      cur.url = line.trim(); channels.push(cur); cur = null;
    }
  }
  return { channels, epg };
}
function parseEpgTime(s){
  const m = String(s || "").match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})\s*([+-]\d{4})?/);
  if (!m) return null;
  const iso = m[1] + "-" + m[2] + "-" + m[3] + "T" + m[4] + ":" + m[5] + ":" + m[6] + (m[7] ? m[7].slice(0, 3) + ":" + m[7].slice(3) : "Z");
  const d = new Date(iso);
  return isNaN(d) ? null : d;
}
async function fetchText(url, timeoutMs = 30000){
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return await r.text();
  } finally { clearTimeout(t); }
}
/* Direct first; if the server blocks the browser (CORS), retry through the
   proxy Edge Function with the signed-in session (proxyFetch is declared in
   the OneTube section; it is only called at runtime, after all defs load). */
async function fetchTextSmart(url){
  try { return await fetchText(url); }
  catch (e) {
    const r = await proxyFetch(url, { method: "GET" });
    if (!r.ok) throw new Error("HTTP " + r.status + " via proxy");
    return await r.text();
  }
}
function parseEpg(xmlText){
  const doc = new DOMParser().parseFromString(xmlText, "text/xml");
  const map = {};
  for (const p of doc.querySelectorAll("programme")){
    const ch = p.getAttribute("channel");
    const start = parseEpgTime(p.getAttribute("start")), stop = parseEpgTime(p.getAttribute("stop"));
    const titleEl = p.querySelector("title");
    const descEl = p.querySelector("desc");
    if (!ch || !start || !stop) continue;
    (map[ch] = map[ch] || []).push({ start, stop, title: titleEl ? titleEl.textContent : "", desc: descEl ? descEl.textContent : "" });
  }
  for (const k of Object.keys(map)) map[k].sort((a, b) => a.start - b.start);
  return map;
}
function nowNext(chId){
  const list = tvEpg[chId] || [];
  const now = Date.now();
  let cur = null, next = null;
  for (const p of list){
    if (p.start.getTime() <= now && p.stop.getTime() > now) cur = p;
    else if (p.start.getTime() > now){ next = p; break; }
  }
  return { cur, next };
}
function fmtClock(d){
  return d ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "";
}
function renderPlaylistManager(){
  const ul = $("tv-playlists"); ul.innerHTML = "";
  for (const p of tvPlaylists){
    const li = document.createElement("li");
    const n = document.createElement("div"); n.className = "name"; n.textContent = p.name || (p.kind === "xtream" ? "Xtream" : "M3U");
    const u = document.createElement("div"); u.className = "url";
    u.textContent = p.kind === "xtream" ? xtreamBase(p) + " · " + p.user : p.url;
    let acEl = null;
    if (p.kind === "xtream" && p.account){
      acEl = document.createElement("div"); acEl.className = "url";
      acEl.textContent = p.account.status
        + (p.account.exp ? " · expires " + new Date(p.account.exp * 1000).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" }) : "")
        + (p.account.max ? " · " + p.account.max + " connection" + (Number(p.account.max) > 1 ? "s" : "") : "");
    }
    const del = document.createElement("button");
    del.className = "btn btn-ghost"; del.type = "button"; del.textContent = "Remove"; del.style.marginTop = "10px"; del.style.height = "40px";
    del.addEventListener("click", () => {
      tvPlaylists = tvPlaylists.filter(x => x !== p); tvSave(); tvLoadedFor = "";
      renderPlaylistManager(); initLiveTV(true);
    });
    li.appendChild(n); li.appendChild(u); if (acEl) li.appendChild(acEl); li.appendChild(del); ul.appendChild(li);
  }
  const sel = $("tv-active"); sel.innerHTML = "";
  tvPlaylists.forEach((p, i) => {
    const o = document.createElement("option"); o.value = String(i);
    o.textContent = p.name || (p.kind === "xtream" ? "Xtream" : "M3U"); sel.appendChild(o);
  });
  renderTvSettings();
}
async function initLiveTV(force){
  tvStore();
  await tvSync();
  renderPlaylistManager();
  const has = tvPlaylists.length > 0;
  $("tv-setup").hidden = has;
  $("tv-main").hidden = !has;
  if (!has) return;
  const idx = Number($("tv-active").value || 0);
  const p = tvPlaylists[idx] || tvPlaylists[0];
  const key = playlistM3uUrl(p);
  if (!force && tvLoadedFor === key){
    tvRefreshEpg(false); // T4/V9: stale guide refreshes itself on open
    if (tvView === "list" && tvChannels.length){ renderTV(); if (liveCurrent) tvScrollToPlaying(); }
    return;
  }
  tvLoadedFor = key;
  const status = $("tv-status");
  status.textContent = "Loading playlist…";
  tvChannels = []; tvEpg = {};
  try {
    const text = await fetchTextSmart(key);
    const parsed = parseM3U(text);
    tvChannels = parsed.channels;
    if (p.kind !== "xtream" && parsed.epg) p.epg = parsed.epg;
    status.textContent = tvChannels.length + " channels" + (playlistEpgUrl(p) ? " · loading guide…" : "");
    tvActivePlaylist = p;
    /* v34 remembered state: land where Jonas left this playlist
       (category, search, view), else Favorites, else Recents, else
       the first group. Never All channels unasked. */
    if (tvRestoredFor !== key){
      tvRestoredFor = key;
      const st = tvStateMap[p.name] || null;
      const groupsNow = [...new Set(tvChannels.map(c => c.group))].sort();
      if (st && (st.group === "" || st.group === "__fav" || st.group === "__recent" || groupsNow.includes(st.group))) tvGroup = st.group;
      else if ([...tvFavs].some(k => k.startsWith((p.name || "") + "|"))) tvGroup = "__fav";
      else if (tvHistory.some(h => h.playlist === p.name)) tvGroup = "__recent";
      else tvGroup = groupsNow[0] || "";
      $("tv-search").value = st && st.search ? st.search : "";
      if (st && (st.view === "guide" || st.view === "list")){
        tvView = st.view;
        $("tv-view-list").classList.toggle("selected", tvView === "list");
        $("tv-view-guide").classList.toggle("selected", tvView === "guide");
      }
    }
    renderTvGroups();
    renderTV();
    const epgUrl = playlistEpgUrl(p);
    if (epgUrl){
      try {
        const xml = await fetchTextSmart(epgUrl);
        tvEpg = parseEpg(xml);
        tvEpgStamp(key);
        status.textContent = tvChannels.length + " channels · guide loaded";
        renderTV();
      } catch (e) { status.textContent = tvChannels.length + " channels · guide could not be loaded (" + e.message + ")"; }
    }
  } catch (e) {
    status.textContent = "Playlist could not be loaded (" + (e.message || "blocked") + "), directly or through the proxy. Check the playlist details.";
  }
  renderTvSettings();
  tvRestoreScroll();
}
/* Category rail + favorites, mirroring the native Live TV anatomy:
   Favorites and All channels first, then the playlist's own groups;
   rows carry number, logo, current program with a progress bar, the
   next program, and a favorite star. */
let tvGroup = "";
let tvActivePlaylist = null;
const TV_FAV_KEY = "homeyo_tv_favs";
let tvFavs = new Set();
try { tvFavs = new Set(JSON.parse(localStorage.getItem(TV_FAV_KEY) || "[]")); } catch (e) { /* fresh */ }
function tvFavKey(c){ return ((tvActivePlaylist && tvActivePlaylist.name) || "") + "|" + c.id; }
function tvFavsSave(){ localStorage.setItem(TV_FAV_KEY, JSON.stringify([...tvFavs])); }

/* ---------------- Live TV v34: convenience state ----------------
   History, hidden channels/groups, remembered view state, scroll,
   buffer preference and the EPG freshness stamp. All localStorage,
   all keyed by playlist name where the spec asks for per-playlist. */
let liveCurrent = null, livePrev = null;
let tvRestoredFor = "";
let tvFilteredLen = 0;

const TV_HIST_KEY = "homeyo_tv_history";
let tvHistory = [];
try { tvHistory = JSON.parse(localStorage.getItem(TV_HIST_KEY) || "[]"); } catch (e) { tvHistory = []; }
function tvHistorySave(){ localStorage.setItem(TV_HIST_KEY, JSON.stringify(tvHistory)); }
function tvHistoryAdd(c){
  if (!c) return;
  const pl = (tvActivePlaylist && tvActivePlaylist.name) || "";
  tvHistory = tvHistory.filter(h => !(h.playlist === pl && h.id === c.id));
  tvHistory.unshift({ playlist: pl, id: c.id, name: c.name, logo: c.logo || "", group: c.group || "", url: c.url });
  if (tvHistory.length > 30) tvHistory.length = 30;
  tvHistorySave();
}
function tvHistoryFor(){ const pl = (tvActivePlaylist && tvActivePlaylist.name) || ""; return tvHistory.filter(h => h.playlist === pl); }

const TV_HIDDEN_KEY = "homeyo_tv_hidden";
let tvHidden = new Set();
try { tvHidden = new Set(JSON.parse(localStorage.getItem(TV_HIDDEN_KEY) || "[]")); } catch (e) { /* fresh */ }
function tvHiddenSave(){ localStorage.setItem(TV_HIDDEN_KEY, JSON.stringify([...tvHidden])); }
function tvIsHidden(c){ return tvHidden.has(tvFavKey(c)); }

const TV_HGROUP_KEY = "homeyo_tv_hidden_groups";
let tvHiddenGroupsMap = {};
try { tvHiddenGroupsMap = JSON.parse(localStorage.getItem(TV_HGROUP_KEY) || "{}"); } catch (e) { tvHiddenGroupsMap = {}; }
function tvHiddenGroups(){ const pl = (tvActivePlaylist && tvActivePlaylist.name) || ""; return new Set(tvHiddenGroupsMap[pl] || []); }
function tvHiddenGroupsSave(set){ const pl = (tvActivePlaylist && tvActivePlaylist.name) || ""; tvHiddenGroupsMap[pl] = [...set]; localStorage.setItem(TV_HGROUP_KEY, JSON.stringify(tvHiddenGroupsMap)); }

const TV_STATE_KEY = "homeyo_tv_state";
let tvStateMap = {};
try { tvStateMap = JSON.parse(localStorage.getItem(TV_STATE_KEY) || "{}"); } catch (e) { tvStateMap = {}; }
function tvStateSave(){
  const pl = (tvActivePlaylist && tvActivePlaylist.name) || "";
  if (!pl) return;
  tvStateMap[pl] = { group: tvGroup, search: $("tv-search").value || "", view: tvView };
  try { localStorage.setItem(TV_STATE_KEY, JSON.stringify(tvStateMap)); } catch (e) { /* quota */ }
}
const TV_LAST_KEY = "homeyo_tv_last";
let tvLastMap = {};
try { tvLastMap = JSON.parse(localStorage.getItem(TV_LAST_KEY) || "{}"); } catch (e) { tvLastMap = {}; }
function tvLastSave(c){
  const pl = (tvActivePlaylist && tvActivePlaylist.name) || "";
  if (!pl || !c) return;
  tvLastMap[pl] = { id: c.id, name: c.name, logo: c.logo || "", group: c.group || "", url: c.url };
  try { localStorage.setItem(TV_LAST_KEY, JSON.stringify(tvLastMap)); } catch (e) { /* quota */ }
}
const TV_SCROLL_KEY = "homeyo_tv_scroll";
let tvScrollMap = {};
try { tvScrollMap = JSON.parse(localStorage.getItem(TV_SCROLL_KEY) || "{}"); } catch (e) { tvScrollMap = {}; }
function tvScrollKey(){ return ((tvActivePlaylist && tvActivePlaylist.name) || "") + "|" + tvGroup; }
function tvRestoreScroll(){
  const y = tvScrollMap[tvScrollKey()];
  if (y) requestAnimationFrame(() => window.scrollTo(0, y));
}
function tvScrollToPlaying(){
  const el = document.querySelector("#tv-list .tv-channel.playing");
  if (el) el.scrollIntoView({ block: "center" });
}
const TV_BUFFER_KEY = "homeyo_tv_buffer";
function tvBufferPref(){ return localStorage.getItem(TV_BUFFER_KEY) || "normal"; }
function tvHlsConfig(){
  const b = tvBufferPref();
  if (b === "small") return { maxBufferLength: 10, maxMaxBufferLength: 30 };
  if (b === "large") return { maxBufferLength: 60, maxMaxBufferLength: 300 };
  return { maxBufferLength: 30, maxMaxBufferLength: 120 };
}
const TV_EPG_AT_KEY = "homeyo_tv_epg_at";
let tvEpgAtMap = {};
try { tvEpgAtMap = JSON.parse(localStorage.getItem(TV_EPG_AT_KEY) || "{}"); } catch (e) { tvEpgAtMap = {}; }
function tvEpgStamp(key){ tvEpgAtMap[key] = Date.now(); try { localStorage.setItem(TV_EPG_AT_KEY, JSON.stringify(tvEpgAtMap)); } catch (e) { /* quota */ } }
let tvEpgBusy = false;
async function tvRefreshEpg(force){
  const p = tvActivePlaylist;
  if (!p || tvEpgBusy) return;
  const epgUrl = playlistEpgUrl(p);
  if (!epgUrl) return;
  const key = playlistM3uUrl(p);
  if (!force && Date.now() - (tvEpgAtMap[key] || 0) < 6 * 3600000) return;
  tvEpgBusy = true;
  try {
    const xml = await fetchTextSmart(epgUrl);
    tvEpg = parseEpg(xml);
    tvEpgStamp(key);
    if (!$("section-livetv").hidden) renderTV();
  } catch (e) { /* keep the guide we have */ }
  tvEpgBusy = false;
}

/* Toast + bottom sheet (V6/V3): every favorite/hide tap confirms. */
let tvToastTimer = null;
function tvToast(msg){
  const t = $("tv-toast"); if (!t) return;
  t.textContent = msg; t.hidden = false;
  clearTimeout(tvToastTimer);
  tvToastTimer = setTimeout(() => { t.hidden = true; }, 2200);
}
function tvSheetOpen(build){
  const body = $("tv-sheet-body"); body.innerHTML = "";
  build(body);
  $("tv-sheet").hidden = false;
}
function tvSheetClose(){ $("tv-sheet").hidden = true; }
function tvSheetBtn(label, primary, fn){
  const b = document.createElement("button");
  b.type = "button"; b.className = "btn " + (primary ? "btn-primary" : "btn-ghost") + " tv-sheet-btn";
  b.textContent = label;
  b.addEventListener("click", () => { tvSheetClose(); if (fn) fn(); });
  return b;
}
function tvSheetTitle(text, sub){
  const wrap = document.createElement("div");
  const t = document.createElement("div"); t.className = "tv-sheet-title"; t.textContent = text;
  wrap.appendChild(t);
  if (sub){ const s = document.createElement("div"); s.className = "muted"; s.textContent = sub; wrap.appendChild(s); }
  return wrap;
}
$("tv-sheet-backdrop").addEventListener("click", tvSheetClose);
function openChannelSheet(c){
  tvSheetOpen((body) => {
    const { cur, next } = nowNext(c.id);
    let sub = "";
    if (cur) sub = "Now: " + cur.title + " · until " + fmtClock(cur.stop);
    if (next) sub += (sub ? "   " : "") + "Next: " + next.title + " " + fmtClock(next.start);
    body.appendChild(tvSheetTitle(c.name, sub || c.group || ""));
    body.appendChild(tvSheetBtn("▶ Play", true, () => playLive(c)));
    const k = tvFavKey(c);
    body.appendChild(tvSheetBtn(tvFavs.has(k) ? "★ Remove from Favorites" : "☆ Add to Favorites", false, () => {
      if (tvFavs.has(k)) tvFavs.delete(k); else tvFavs.add(k);
      tvFavsSave();
      tvToast(tvFavs.has(k) ? "Added to Favorites" : "Removed from Favorites");
      renderTV();
    }));
    body.appendChild(tvSheetBtn("Hide channel", false, () => {
      tvHidden.add(k); tvHiddenSave();
      tvToast("Channel hidden");
      renderTV(); renderTvSettings();
    }));
    if (c.group) body.appendChild(tvSheetBtn("Hide group: " + c.group, false, () => {
      const set = tvHiddenGroups(); set.add(c.group); tvHiddenGroupsSave(set);
      if (tvGroup === c.group) tvGroup = "";
      tvToast("Group hidden");
      renderTvGroups(); renderTV(); renderTvSettings();
    }));
    body.appendChild(tvSheetBtn("Cancel", false, null));
  });
}
function openProgramSheet(c, p){
  tvSheetOpen((body) => {
    body.appendChild(tvSheetTitle(p.title || "Program", c.name + " · " + fmtClock(p.start) + " - " + fmtClock(p.stop)));
    if (p.desc){ const d = document.createElement("p"); d.className = "muted"; d.textContent = p.desc; body.appendChild(d); }
    body.appendChild(tvSheetBtn("▶ Play " + c.name, true, () => playLive(c)));
    body.appendChild(tvSheetBtn("Close", false, null));
  });
}
/* Live TV settings panel (in the Playlists sheet): buffer size (V8),
   per-group visibility (V7), hidden-channel manager (V3). */
function renderTvSettings(){
  const buf = $("tv-buffer");
  if (buf){
    if (!buf.dataset.wired){
      buf.dataset.wired = "1";
      buf.addEventListener("change", () => { localStorage.setItem(TV_BUFFER_KEY, buf.value); tvToast("Buffer: " + buf.options[buf.selectedIndex].text); });
    }
    buf.value = tvBufferPref();
  }
  const gt = $("tv-group-toggles");
  if (gt){
    gt.innerHTML = "";
    if (!tvActivePlaylist || !tvChannels.length){
      gt.innerHTML = '<p class="muted">Load a playlist first.</p>';
    } else {
      const hiddenG = tvHiddenGroups();
      for (const g of [...new Set(tvChannels.map(c => c.group))].sort()){
        const row = document.createElement("label");
        row.className = "tv-setrow";
        const cb = document.createElement("input");
        cb.type = "checkbox"; cb.checked = !hiddenG.has(g);
        cb.addEventListener("change", () => {
          const set = tvHiddenGroups();
          if (cb.checked) set.delete(g); else set.add(g);
          tvHiddenGroupsSave(set);
          if (!cb.checked && tvGroup === g) tvGroup = "";
          tvToast(cb.checked ? "Group shown" : "Group hidden");
          renderTvGroups(); renderTV();
        });
        const span = document.createElement("span"); span.textContent = g;
        row.appendChild(cb); row.appendChild(span);
        gt.appendChild(row);
      }
    }
  }
  const hl = $("tv-hidden-list");
  if (hl){
    hl.innerHTML = "";
    const pl = (tvActivePlaylist && tvActivePlaylist.name) || "";
    const mine = [...tvHidden].filter(k => k.startsWith(pl + "|"));
    if (!mine.length) hl.innerHTML = '<p class="muted">No hidden channels.</p>';
    for (const k of mine){
      const id = k.slice(pl.length + 1);
      const c = tvChannels.find(x => x.id === id);
      const row = document.createElement("div"); row.className = "tv-setrow";
      const span = document.createElement("span"); span.textContent = c ? c.name : id;
      const b = document.createElement("button");
      b.type = "button"; b.className = "btn btn-ghost sm"; b.textContent = "Unhide";
      b.addEventListener("click", () => { tvHidden.delete(k); tvHiddenSave(); tvToast("Channel is back in the list"); renderTV(); renderTvSettings(); });
      row.appendChild(span); row.appendChild(b);
      hl.appendChild(row);
    }
  }
}
/* One scroll listener for Live TV: remember position per category and
   grow the rendered page as the bottom approaches. */
let tvScrollTick = false;
window.addEventListener("scroll", () => {
  if ($("section-livetv").hidden || tvView !== "list" || !tvActivePlaylist) return;
  tvScrollMap[tvScrollKey()] = window.scrollY || 0;
  if (!tvScrollTick){
    tvScrollTick = true;
    setTimeout(() => { tvScrollTick = false; try { localStorage.setItem(TV_SCROLL_KEY, JSON.stringify(tvScrollMap)); } catch (e) { /* quota */ } }, 400);
  }
  const list = $("tv-list");
  if (list && tvRenderedCount > 0 && tvRenderedCount < tvFilteredLen && list.getBoundingClientRect().bottom < window.innerHeight + 900){
    tvPage++; renderList();
  }
}, { passive: true });
function renderTvGroups(){
  const wrap = $("tv-groups"); if (!wrap) return;
  wrap.innerHTML = "";
  /* v34 order (spec §1): Favorites, Recents, the playlist's groups,
     All channels last. Hidden groups (V7) leave the rail entirely. */
  const hiddenG = tvHiddenGroups();
  const items = [{ v: "__fav", label: "★ Favorites" }, { v: "__recent", label: "↻ Recents" }];
  for (const g of [...new Set(tvChannels.map(c => c.group))].sort()) if (!hiddenG.has(g)) items.push({ v: g, label: g });
  items.push({ v: "", label: "All channels" });
  if (tvGroup && !items.some(it => it.v === tvGroup)) tvGroup = "";
  for (const it of items){
    const b = document.createElement("button");
    b.type = "button"; b.className = "tv-gitem" + (tvGroup === it.v ? " selected" : "");
    b.textContent = it.label;
    b.addEventListener("click", () => { tvGroup = it.v; tvStateSave(); renderTvGroups(); renderTV(); });
    wrap.appendChild(b);
  }
}
function tvFiltered(){
  const q = ($("tv-search").value || "").toLowerCase();
  const match = (c) => {
    if (!q) return true;
    if (c.name.toLowerCase().includes(q)) return true;
    const { cur } = nowNext(c.id); // search also matches the current program title
    return !!(cur && cur.title && cur.title.toLowerCase().includes(q));
  };
  if (tvGroup === "__recent"){
    const out = [];
    for (const h of tvHistoryFor()){
      const c = tvChannels.find(x => x.id === h.id);
      if (c && !tvIsHidden(c) && match(c)) out.push(c);
    }
    return out;
  }
  return tvChannels.filter(c => {
    if (tvIsHidden(c)) return false;
    if (tvGroup === "__fav" && !tvFavs.has(tvFavKey(c))) return false;
    if (tvGroup && tvGroup !== "__fav" && c.group !== tvGroup) return false;
    return match(c);
  });
}
function channelRow(c, num){
  const row = document.createElement("div");
  row.className = "tv-channel";
  row.dataset.cid = String(c.id); row.dataset.curl = c.url || "";
  const isPlaying = !!(liveCurrent && liveCurrent.id === c.id && liveCurrent.url === c.url);
  if (isPlaying) row.classList.add("playing");
  const numEl = document.createElement("div"); numEl.className = "tv-num"; numEl.textContent = num;
  row.appendChild(numEl);
  if (c.logo){ const img = document.createElement("img"); img.loading = "lazy"; img.src = c.logo; img.alt = ""; row.appendChild(img); }
  const wrap = document.createElement("div"); wrap.className = "tv-meta";
  const nm = document.createElement("div"); nm.className = "nm"; nm.textContent = c.name;
  const badge = (c.name.match(/\b(FHD|UHD|4K|HD|SD)\b/i) || [])[1];
  if (badge){ const bd = document.createElement("span"); bd.className = "tv-badge"; bd.textContent = badge.toUpperCase(); nm.appendChild(bd); }
  if (isPlaying){ const tag = document.createElement("span"); tag.className = "tv-playing-tag"; tag.textContent = "Playing"; nm.appendChild(tag); }
  wrap.appendChild(nm);
  const { cur, next } = nowNext(c.id);
  if (cur){
    const np = document.createElement("div"); np.className = "np";
    const bold = document.createElement("b"); bold.textContent = cur.title;
    np.appendChild(bold);
    np.appendChild(document.createTextNode(" · until " + fmtClock(cur.stop)));
    wrap.appendChild(np);
    const prog = document.createElement("div"); prog.className = "tv-prog";
    const fill = document.createElement("i");
    const pct = Math.max(0, Math.min(100, (Date.now() - cur.start.getTime()) / (cur.stop.getTime() - cur.start.getTime()) * 100));
    fill.style.width = pct + "%";
    prog.appendChild(fill); wrap.appendChild(prog);
    if (next){ const nx = document.createElement("div"); nx.className = "tv-next"; nx.textContent = "Next: " + next.title; wrap.appendChild(nx); }
  }
  row.appendChild(wrap);
  const star = document.createElement("button");
  star.type = "button"; star.className = "tv-fav" + (tvFavs.has(tvFavKey(c)) ? " on" : "");
  star.textContent = tvFavs.has(tvFavKey(c)) ? "★" : "☆";
  star.setAttribute("aria-label", "Favorite");
  star.addEventListener("click", (e) => {
    e.stopPropagation();
    const k = tvFavKey(c);
    if (tvFavs.has(k)) tvFavs.delete(k); else tvFavs.add(k);
    tvFavsSave();
    tvToast(tvFavs.has(k) ? "Added to Favorites" : "Removed from Favorites");
    if (tvGroup === "__fav") renderTV();
    else { star.textContent = tvFavs.has(k) ? "★" : "☆"; star.classList.toggle("on", tvFavs.has(k)); }
  });
  row.appendChild(star);
  /* Tap plays. Long-press (or right-click) opens the channel sheet
     (V3): Play, Favorite, Hide channel, Hide group. A press that turns
     into a scroll cancels, and the click after a long-press is eaten. */
  let pressTimer = null, pressed = false, pressX = 0, pressY = 0;
  row.addEventListener("pointerdown", (e) => {
    pressed = false; pressX = e.clientX; pressY = e.clientY;
    clearTimeout(pressTimer);
    pressTimer = setTimeout(() => { pressed = true; openChannelSheet(c); }, 550);
  });
  row.addEventListener("pointermove", (e) => {
    if (Math.abs(e.clientX - pressX) > 10 || Math.abs(e.clientY - pressY) > 10) clearTimeout(pressTimer);
  });
  ["pointerup", "pointercancel", "pointerleave"].forEach(ev => row.addEventListener(ev, () => clearTimeout(pressTimer)));
  row.addEventListener("contextmenu", (e) => { e.preventDefault(); clearTimeout(pressTimer); openChannelSheet(c); });
  row.addEventListener("click", () => { if (pressed){ pressed = false; return; } playLive(c); });
  return row;
}
function renderTV(){
  if (tvView === "guide") renderGuide(); else renderList();
}
let tvPage = 0, tvRenderedCount = 0, tvFilterKey = "";
const TV_PAGE_SIZE = 400;
function renderList(){
  $("tv-guide").hidden = true; $("tv-list").hidden = false;
  const list = $("tv-list");
  const chans = tvFiltered();
  tvFilteredLen = chans.length;
  const fk = tvGroup + "|" + ($("tv-search").value || "") + "|" + chans.length + "|" + ((tvActivePlaylist && tvActivePlaylist.name) || "");
  if (fk !== tvFilterKey){ tvFilterKey = fk; tvPage = 0; tvRenderedCount = 0; list.innerHTML = ""; }
  const upto = Math.min(chans.length, (tvPage + 1) * TV_PAGE_SIZE);
  if (!chans.length){
    list.innerHTML = '<p class="muted">No channels match.</p>';
  } else {
    for (let i = tvRenderedCount; i < upto; i++) list.appendChild(channelRow(chans[i], i + 1));
  }
  tvRenderedCount = upto;
  /* Keep the playing outline right even when the rows were not rebuilt. */
  if (liveCurrent){
    list.querySelectorAll(".tv-channel.playing").forEach(r => {
      if (r.dataset.cid !== String(liveCurrent.id) || r.dataset.curl !== (liveCurrent.url || "")) r.classList.remove("playing");
    });
    list.querySelectorAll(".tv-channel").forEach(r => {
      if (r.dataset.cid === String(liveCurrent.id) && r.dataset.curl === (liveCurrent.url || "")) r.classList.add("playing");
    });
  }
  const cnt = $("tv-count");
  if (cnt){ cnt.hidden = !chans.length; cnt.textContent = chans.length ? (tvRenderedCount >= chans.length ? chans.length + " channels" : chans.length + " channels · " + tvRenderedCount + " loaded, scroll for more") : ""; }
  updateTvResume();
}
function updateTvResume(){
  const wrap = $("tv-resume"), btn = $("tv-resume-btn");
  if (!wrap || !btn) return;
  const pl = (tvActivePlaylist && tvActivePlaylist.name) || "";
  const last = pl ? tvLastMap[pl] : null;
  if (!last){ wrap.hidden = true; return; }
  wrap.hidden = false;
  btn.textContent = "▶ Resume " + last.name;
  btn.onclick = () => {
    const c = tvChannels.find(x => x.id === last.id) || last;
    playLive(c);
  };
}
/* Guide preview pane (V1, wide screens only): plays the focused
   channel muted in the guide header. Uses its own Hls instance and
   the same candidate chain as the main player, and never runs while
   the main player is busy (panels cap concurrent connections). */
let gpHls = null, gpChannel = null;
function stopGuidePreview(){
  if (gpHls){ gpHls.destroy(); gpHls = null; }
  const v = $("gp-video");
  if (v){ v.oncanplay = null; v.onerror = null; v.removeAttribute("src"); v.load(); }
  gpChannel = null;
}
function gpTry(video, cand, sbToken){
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok) => { if (!done){ done = true; clearTimeout(t); resolve(ok); } };
    const t = setTimeout(() => finish(false), 7000);
    if (/\.m3u8(\?|#|$)/i.test(cand.url) && window.Hls && Hls.isSupported()){
      const cfg = tvHlsConfig();
      let src = cand.url;
      if (cand.proxy){
        src = PROXY_URL + "?url=" + encodeURIComponent(cand.url);
        cfg.xhrSetup = (xhr) => {
          xhr.setRequestHeader("Authorization", "Bearer " + sbToken);
          xhr.setRequestHeader("apikey", SUPABASE_ANON_KEY);
        };
      }
      gpHls = new Hls(cfg); gpHls.loadSource(src); gpHls.attachMedia(video);
      gpHls.on(Hls.Events.MANIFEST_PARSED, () => { video.play().catch(() => {}); finish(true); });
      gpHls.on(Hls.Events.ERROR, (_e, d) => { if (d && d.fatal) finish(false); });
    } else if (!cand.proxy){
      video.src = cand.url;
      video.oncanplay = () => finish(true);
      video.onerror = () => finish(false);
      video.play().catch(() => {});
    } else finish(false);
  });
}
async function gpLoad(c){
  const video = $("gp-video");
  if (!video) return;
  gpChannel = c;
  const nameEl = $("gp-name"), progEl = $("gp-prog");
  if (nameEl) nameEl.textContent = c.name;
  const { cur } = nowNext(c.id);
  if (progEl) progEl.textContent = (cur ? cur.title + " · until " + fmtClock(cur.stop) : "") + (liveCurrent ? " (main player is busy; Play switches it)" : "");
  if (gpHls){ gpHls.destroy(); gpHls = null; }
  video.oncanplay = null; video.onerror = null;
  video.removeAttribute("src"); video.load();
  if (liveCurrent) return;
  let sbToken = "";
  try { const { data } = await client.auth.getSession(); sbToken = data && data.session ? data.session.access_token : ""; } catch (e) { /* proxy attempt will fail over */ }
  for (const cand of liveCandidates(c)){
    if (gpChannel !== c) return; // a newer focus took the pane
    const ok = await gpTry(video, cand, sbToken);
    if (ok) return;
    if (gpHls){ gpHls.destroy(); gpHls = null; }
  }
}
function renderGuide(){
  stopGuidePreview();
  $("tv-list").hidden = true;
  const guide = $("tv-guide"); guide.hidden = false; guide.innerHTML = "";
  const all = tvFiltered();
  const chans = all.filter(c => (tvEpg[c.id] || []).length).slice(0, 200);
  const head = document.createElement("div"); head.className = "guide-head";
  const plKey = tvActivePlaylist ? playlistM3uUrl(tvActivePlaylist) : "";
  const at = plKey ? tvEpgAtMap[plKey] : 0;
  const stamp = document.createElement("span"); stamp.className = "muted";
  stamp.textContent = (at ? "Guide updated " + fmtClock(new Date(at)) : "Guide not loaded yet") + " · Guide shows " + chans.length + " of " + all.length + " channels";
  const ref = document.createElement("button"); ref.type = "button"; ref.className = "btn btn-ghost guide-refresh"; ref.textContent = "↻ Refresh";
  ref.addEventListener("click", () => tvRefreshEpg(true));
  head.appendChild(stamp); head.appendChild(ref);
  guide.appendChild(head);
  const wide = window.matchMedia("(min-width: 900px)").matches;
  if (wide){
    const previewBox = document.createElement("div"); previewBox.className = "guide-preview";
    const vid = document.createElement("video");
    vid.id = "gp-video"; vid.muted = true; vid.playsInline = true; vid.setAttribute("playsinline", "");
    const info = document.createElement("div"); info.className = "gp-info";
    const gn = document.createElement("div"); gn.id = "gp-name"; gn.className = "gp-name";
    const gprog = document.createElement("div"); gprog.id = "gp-prog"; gprog.className = "muted";
    const gp = document.createElement("button"); gp.type = "button"; gp.className = "btn btn-primary"; gp.textContent = "▶ Play channel";
    gp.addEventListener("click", () => { if (gpChannel) playLive(gpChannel); });
    info.appendChild(gn); info.appendChild(gprog); info.appendChild(gp);
    previewBox.appendChild(vid); previewBox.appendChild(info);
    guide.appendChild(previewBox);
  }
  if (!chans.length){ const m = document.createElement("p"); m.className = "muted"; m.textContent = "No guide data for these channels yet."; guide.appendChild(m); return; }
  const now = new Date();
  const winStart = new Date(now); winStart.setMinutes(0, 0, 0);
  const HOURS = 6, PPM = 3; // px per minute
  const width = HOURS * 60 * PPM;
  const wrap = document.createElement("div"); wrap.className = "guide-wrap";
  const inner = document.createElement("div"); inner.className = "guide-inner";
  inner.style.width = (150 + width) + "px";
  const times = document.createElement("div"); times.className = "guide-times"; times.style.position = "relative"; times.style.height = "44px";
  const corner = document.createElement("div"); corner.className = "guide-chan"; corner.style.height = "44px"; times.appendChild(corner);
  const trackHead = document.createElement("div"); trackHead.className = "guide-track";
  for (let h = 0; h <= HOURS; h++){
    const t = document.createElement("span"); t.className = "guide-time";
    t.style.left = (h * 60 * PPM + 6) + "px";
    const d = new Date(winStart.getTime() + h * 3600000);
    t.textContent = fmtClock(d);
    trackHead.appendChild(t);
  }
  times.appendChild(trackHead); inner.appendChild(times);
  const nowLine = document.createElement("div"); nowLine.className = "guide-nowline";
  nowLine.style.left = (150 + (now - winStart) / 60000 * PPM) + "px";
  inner.appendChild(nowLine);
  for (const c of chans){
    const row = document.createElement("div"); row.className = "guide-row";
    const chan = document.createElement("div"); chan.className = "guide-chan";
    if (c.logo){ const img = document.createElement("img"); img.loading = "lazy"; img.src = c.logo; img.alt = ""; chan.appendChild(img); }
    chan.appendChild(document.createTextNode(c.name));
    chan.addEventListener("click", () => gpLoad(c)); // focus the preview pane (wide screens)
    const track = document.createElement("div"); track.className = "guide-track";
    for (const p of tvEpg[c.id]){
      if (p.stop < winStart || p.start > new Date(winStart.getTime() + HOURS * 3600000)) continue;
      const b = document.createElement("button"); b.type = "button";
      b.className = "guide-prog" + (p.start <= now && p.stop > now ? " now" : "");
      b.style.left = Math.max(0, (p.start - winStart) / 60000 * PPM) + "px";
      b.style.width = Math.max(44, (p.stop - p.start) / 60000 * PPM - 4) + "px";
      b.textContent = p.title + "  " + fmtClock(p.start);
      b.title = p.title + " · " + fmtClock(p.start) + " - " + fmtClock(p.stop);
      b.addEventListener("click", () => openProgramSheet(c, p)); // info first, Play inside (audit #7)
      track.appendChild(b);
    }
    row.appendChild(chan); row.appendChild(track); inner.appendChild(row);
  }
  wrap.appendChild(inner); guide.appendChild(wrap);
  if (wide && chans.length) gpLoad(chans[0]);
}
/* Stream URL candidates, tried in order. Xtream panels hand out .ts
   URLs (rewritten to .m3u8, the same streams over HLS) and sometimes
   extension-less URLs (same trick). An http-only panel is blocked by
   the browser inside the https page, so after the direct and https
   attempts the HLS stream is routed through the account proxy
   (Jonas's call, 2026-12-21): the function fetches the panel server-
   side and rewrites the playlist so segments follow the same path. */
function liveCandidates(c){
  const out = [];
  const seen = new Set();
  const push = (url, proxy) => {
    const k = (proxy ? "p:" : "d:") + url;
    if (url && !seen.has(k)){ seen.add(k); out.push({ url, proxy }); }
  };
  const url = c.url || "";
  let m3 = url;
  if (/\.ts(\?|$)/i.test(m3)) m3 = m3.replace(/\.ts(\?|$)/, ".m3u8$1");
  else if (tvActivePlaylist && tvActivePlaylist.kind === "xtream" && !/\.[a-z0-9]{2,5}(\?|#|$)/i.test(m3)) m3 = m3 + ".m3u8";
  /* Xtream panels come in two shapes: some serve HLS at the same
     address as the raw stream, others only under /live/ (Jonas's
     panel: the extension-less root address is raw TS, root .m3u8 is
     a 404, and /live/<creds>/<id>.m3u8 is the HLS playlist, verified
     against his panel 2026-12-21). Generate both shapes. */
  const bases = [m3];
  if (tvActivePlaylist && tvActivePlaylist.kind === "xtream"){
    try {
      const u = new URL(m3);
      const segs = u.pathname.split("/").filter(Boolean);
      if (segs.length && segs[0] !== "live" && segs.length <= 4){
        const v = new URL(m3); v.pathname = "/live/" + segs.join("/"); bases.push(v.toString());
      } else if (segs[0] === "live" && segs.length > 1){
        const v = new URL(m3); v.pathname = "/" + segs.slice(1).join("/"); bases.push(v.toString());
      }
    } catch (e) { /* not a parseable URL; single-shape is fine */ }
  }
  for (const b of bases){
    push(b, false);
    if (b.startsWith("http://")) push("https://" + b.slice(7), false);
    if (/\.m3u8(\?|#|$)/i.test(b)) push(b, true);
  }
  push(url, false);
  if (url.startsWith("http://")) push("https://" + url.slice(7), false);
  return out;
}
function liveFailMsg(url){
  if (url.startsWith("http://")) return "This channel could not be played, even through the proxy. The panel may be down, out of connections, or refusing the stream right now.";
  return "This channel's stream could not be played in the browser. The server may refuse browser playback or use a format the browser cannot decode; the native app is the fallback for this one.";
}
/* Info banner: shown on channel start and on every surf, with the
   channel logo/name and now/next. Auto-fades after 5s, except the
   failure message, which stays (CH+/CH- keep working, spec check 10). */
let liveBannerTimer = null;
function liveBannerShow(c, msg){
  const b = $("live-banner"); if (!b) return;
  const logo = $("live-banner-logo");
  if (c.logo){ logo.src = c.logo; logo.hidden = false; } else logo.hidden = true;
  $("live-banner-name").textContent = c.name;
  const nowEl = $("live-banner-now"), nextEl = $("live-banner-next");
  const progWrap = $("live-banner-progwrap"), prog = $("live-banner-prog");
  let sticky = false;
  if (msg){
    nowEl.textContent = msg; nextEl.textContent = ""; progWrap.hidden = true;
    sticky = msg.indexOf("Could not play") === 0;
  } else {
    const { cur, next } = nowNext(c.id);
    if (cur){
      nowEl.textContent = cur.title + " · " + fmtClock(cur.start) + " - " + fmtClock(cur.stop);
      progWrap.hidden = false;
      prog.style.width = Math.max(0, Math.min(100, (Date.now() - cur.start.getTime()) / (cur.stop.getTime() - cur.start.getTime()) * 100)) + "%";
    } else { nowEl.textContent = ""; progWrap.hidden = true; }
    nextEl.textContent = next ? "Next: " + next.title + " · " + fmtClock(next.start) : "";
  }
  b.hidden = false;
  b.classList.remove("dim");
  clearTimeout(liveBannerTimer);
  if (!sticky) liveBannerTimer = setTimeout(() => { b.classList.add("dim"); }, 5000);
}
async function playLive(c){
  const overlay = $("player-overlay"), video = $("player");
  if (hls){ hls.destroy(); hls = null; }
  stopGuidePreview();
  overlay.classList.remove("mini"); video.controls = true;
  $("live-mini-close").hidden = true;
  $("live-list-panel").hidden = true;
  currentPlay = null;
  video.removeAttribute("src"); video.load(); playerNote("");
  overlay.hidden = false;
  $("player-title").textContent = c.name;
  $("player-close").textContent = "▾ Minimize";
  $("player-live-tools").hidden = false;
  $("live-ch-btns").hidden = false;
  if (liveCurrent && liveCurrent.id !== c.id) livePrev = liveCurrent;
  liveCurrent = c;
  tvHistoryAdd(c); tvLastSave(c);
  liveBannerShow(c, "Loading…");
  if (!$("section-livetv").hidden) renderTV();
  let sbToken = "";
  try { const { data } = await client.auth.getSession(); sbToken = data && data.session ? data.session.access_token : ""; } catch (e) { /* proxy attempt will fail over */ }
  const candidates = liveCandidates(c);
  let idx = 0, settled = false, goodIdx = -1, failoverUsed = false;
  const errs = [];
  if (!(window.Hls && Hls.isSupported())) errs.push("hls.js unsupported in this browser");
  const fail = () => {
    if (settled){
      /* N1 silent failover: playback had started, then died. Try the
         next candidate (or reload the good one) once, no prompt. */
      if (!failoverUsed){
        failoverUsed = true;
        settled = false;
        idx = (goodIdx + 1 < candidates.length) ? goodIdx + 1 : goodIdx;
        liveBannerShow(c, "Stream dropped, switching source…");
        attempt();
      } else {
        playerNote(liveFailMsg(candidates[0].url) + (errs.length ? " [" + errs.join(" | ").slice(0, 400) + "]" : ""));
        liveBannerShow(c, "Could not play this channel. CH+ still works.");
      }
      return;
    }
    idx++;
    if (idx < candidates.length) attempt();
    else { settled = true; playerNote(liveFailMsg(candidates[0].url) + (errs.length ? " [" + errs.join(" | ").slice(0, 400) + "]" : "")); liveBannerShow(c, "Could not play this channel. CH+ still works."); }
  };
  const attempt = () => {
    const cand = candidates[idx];
    if (hls){ hls.destroy(); hls = null; }
    video.onerror = null; video.oncanplay = null;
    video.removeAttribute("src"); video.load();
    if (/\.m3u8(\?|#|$)/i.test(cand.url) && window.Hls && Hls.isSupported()){
      const cfg = tvHlsConfig();
      let src = cand.url;
      if (cand.proxy){
        src = PROXY_URL + "?url=" + encodeURIComponent(cand.url);
        cfg.xhrSetup = (xhr) => {
          xhr.setRequestHeader("Authorization", "Bearer " + sbToken);
          xhr.setRequestHeader("apikey", SUPABASE_ANON_KEY);
        };
      }
      hls = new Hls(cfg); hls.loadSource(src); hls.attachMedia(video);
      hls.on(Hls.Events.ERROR, (_e, data) => {
        if (data && data.fatal){
          errs.push("try " + (idx + 1) + (cand.proxy ? " proxy" : "") + ": " + (data.type || "") + "/" + (data.details || "") +
            (data.response && data.response.code ? " http " + data.response.code : ""));
          fail();
        }
      });
      hls.on(Hls.Events.MANIFEST_PARSED, () => { settled = true; goodIdx = idx; playerNote(""); liveBannerShow(c); });
    } else if (!cand.proxy) {
      video.src = cand.url;
      video.onerror = () => { errs.push("try " + (idx + 1) + ": video error " + (video.error ? video.error.code : "?")); fail(); };
      video.oncanplay = () => { settled = true; goodIdx = idx; playerNote(""); liveBannerShow(c); };
    } else { errs.push("try " + (idx + 1) + " proxy: skipped, hls unsupported"); fail(); return; }
    video.play().catch(() => { /* user can press play */ });
  };
  attempt();
}
/* Channel surfing inside the player: CH buttons, swipe, keys, and the
   Channels overlay list (with the History row, V4) over the video. */
function surfChannel(dir){
  if (!liveCurrent) return;
  const list = tvFiltered();
  if (list.length < 2) return;
  const i = list.findIndex(x => x.id === liveCurrent.id && x.url === liveCurrent.url);
  if (i === -1){ playLive(dir > 0 ? list[0] : list[list.length - 1]); return; }
  playLive(list[(i + dir + list.length) % list.length]);
}
function closeLiveList(){ const p = $("live-list-panel"); if (p) p.hidden = true; }
function openLiveList(){
  const panel = $("live-list-panel"); if (!panel) return;
  const hist = tvHistoryFor().slice(0, 12);
  const hw = $("live-history-wrap"), hr = $("live-history-row");
  hr.innerHTML = "";
  hw.hidden = !hist.length;
  for (const h of hist){
    const t = document.createElement("button");
    t.type = "button"; t.className = "live-hist-tile";
    if (h.logo){ const img = document.createElement("img"); img.src = h.logo; img.alt = ""; t.appendChild(img); }
    const s = document.createElement("span"); s.textContent = h.name; t.appendChild(s);
    t.addEventListener("click", () => {
      closeLiveList();
      playLive(tvChannels.find(x => x.id === h.id) || h);
    });
    hr.appendChild(t);
  }
  const rows = $("live-list-rows"); rows.innerHTML = "";
  const chans = tvFiltered().slice(0, 600);
  chans.forEach((c, i) => {
    const r = channelRow(c, i + 1);
    r.addEventListener("click", () => closeLiveList());
    rows.appendChild(r);
  });
  if (!chans.length) rows.innerHTML = '<p class="muted">No channels in this view.</p>';
  panel.hidden = false;
  const cur = rows.querySelector(".tv-channel.playing");
  if (cur) cur.scrollIntoView({ block: "center" });
}
$("live-ch-up").addEventListener("click", () => surfChannel(1));
$("live-ch-down").addEventListener("click", () => surfChannel(-1));
$("player-channels").addEventListener("click", openLiveList);
$("live-list-close").addEventListener("click", closeLiveList);
$("player-last").addEventListener("click", () => { if (livePrev) playLive(livePrev); });
$("live-mini-close").addEventListener("click", (e) => { e.stopPropagation(); stopPlayer(); });
$("player-overlay").addEventListener("click", () => {
  const ov = $("player-overlay");
  if (ov.classList.contains("mini")){
    ov.classList.remove("mini");
    $("player").controls = true;
    $("live-mini-close").hidden = true;
  }
});
let tvTouch = null;
$("player").addEventListener("touchstart", (e) => {
  if (!liveCurrent) return;
  const t = e.changedTouches[0];
  tvTouch = { x: t.clientX, y: t.clientY };
}, { passive: true });
$("player").addEventListener("touchend", (e) => {
  if (!liveCurrent || !tvTouch) return;
  const t = e.changedTouches[0];
  const dx = t.clientX - tvTouch.x, dy = t.clientY - tvTouch.y;
  tvTouch = null;
  if (Math.abs(dy) > 60 && Math.abs(dy) > Math.abs(dx) * 1.5) surfChannel(dy < 0 ? 1 : -1); // swipe up = next
}, { passive: true });
document.addEventListener("keydown", (e) => {
  const ov = $("player-overlay");
  if (!liveCurrent || ov.hidden || ov.classList.contains("mini")) return;
  if (e.key === "ArrowDown"){ e.preventDefault(); surfChannel(1); }
  else if (e.key === "ArrowUp"){ e.preventDefault(); surfChannel(-1); }
  else if (e.key === "ArrowRight"){ openLiveList(); }
  else if (e.key === "ArrowLeft"){ closeLiveList(); }
  else if (e.key === "Escape"){ if (!$("live-list-panel").hidden) closeLiveList(); else minimizeLivePlayer(); }
});
$("tv-kind").addEventListener("change", () => {
  const xt = $("tv-kind").value === "xtream";
  $("tv-m3u-fields").hidden = xt; $("tv-xtream-fields").hidden = !xt;
});
$("tv-add-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const err = $("tv-form-error"); err.hidden = true;
  const kind = $("tv-kind").value;
  const name = $("tv-name").value.trim();
  let p = null;
  if (kind === "xtream"){
    const server = $("tv-server").value.trim(), user = $("tv-user").value.trim(), pass = $("tv-pass").value;
    if (!server || !user || !pass){ err.textContent = "Server, username and password are all required."; err.hidden = false; return; }
    p = { kind, name: name || "Xtream", server, user, pass };
    /* Verify the login against the panel like the native app does:
       player_api answers with the account's real status. A panel that
       answers auth != 1 means bad credentials, so refuse the save. A
       panel that cannot be reached at all saves unverified. */
    try {
      const apiUrl = xtreamBase(p) + "/player_api.php?username=" + encodeURIComponent(user) + "&password=" + encodeURIComponent(pass);
      const info = JSON.parse(await fetchTextSmart(apiUrl));
      const ui = info && info.user_info;
      if (ui){
        if (Number(ui.auth) !== 1){ err.textContent = "The server rejected this login. Check the username and password."; err.hidden = false; return; }
        p.account = {
          status: ui.status || "Active",
          exp: ui.exp_date ? Number(ui.exp_date) : null,
          max: ui.max_connections || null
        };
      }
    } catch (e2) { p.account = { status: "Unverified" }; }
  } else {
    const url = $("tv-url").value.trim();
    if (!url){ err.textContent = "Playlist URL is required."; err.hidden = false; return; }
    p = { kind, name: name || "M3U playlist", url };
  }
  tvStore(); tvPlaylists.push(p); tvSave(); tvLoadedFor = "";
  e.target.reset(); $("tv-m3u-fields").hidden = false; $("tv-xtream-fields").hidden = true;
  initLiveTV(true);
});
$("tv-active").addEventListener("change", () => { tvLoadedFor = ""; initLiveTV(true); });
$("tv-search").addEventListener("input", () => { renderTV(); tvStateSave(); });
$("tv-view-list").addEventListener("click", () => { tvView = "list"; $("tv-view-list").classList.add("selected"); $("tv-view-guide").classList.remove("selected"); tvStateSave(); renderTV(); });
$("tv-view-guide").addEventListener("click", () => { tvView = "guide"; $("tv-view-guide").classList.add("selected"); $("tv-view-list").classList.remove("selected"); tvStateSave(); renderTV(); });
$("tv-manage").addEventListener("click", () => { $("tv-main").hidden = true; $("tv-setup").hidden = false; renderPlaylistManager(); });

/* ---------------- OneTube (W3) ----------------
   Browse/search via InnerTube from the browser (same clients the iOS app
   rotates). Playback is the YouTube IFrame embed, per the plan. Account
   features are a stretch goal and are not in W3. */
/* The proxy (Supabase Edge Function "proxy" in the homeyo project) forwards
   requests browsers cannot make directly. It only answers signed-in users. */
const PROXY_URL = SUPABASE_URL + "/functions/v1/proxy";
async function proxyFetch(target, options = {}){
  const { data } = await client.auth.getSession();
  const token = data && data.session ? data.session.access_token : "";
  if (!token) throw new Error("not signed in");
  const r = await fetch(PROXY_URL + "?url=" + encodeURIComponent(target), {
    ...options,
    headers: { "Authorization": "Bearer " + token, "apikey": SUPABASE_ANON_KEY, ...(options.headers || {}) }
  });
  return r;
}
const OT_CLIENTS = [
  { key: "AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8",
    context: { client: { clientName: "WEB", clientVersion: "2.20240726.00.00", hl: "en", gl: "US" } } },
  { key: "AIzaSyA8eiZmM1FaDVjRy-df2KTyQ_vz_yYM39w",
    context: { client: { clientName: "TVHTML5", clientVersion: "7.20240724.13.00", hl: "en", gl: "US" } } }
];
const OT_TABS = [
  { id: "home", label: "Home" },
  { id: "live", label: "Live", query: "live stream now" },
  { id: "music", label: "Music", query: "music videos" },
  { id: "gaming", label: "Gaming", query: "gaming videos" },
  { id: "news", label: "News", query: "news today" },
  { id: "sports", label: "Sports", query: "sports highlights" }
];
let otTab = "home";
let otStarted = false;
let otCols = Number(localStorage.getItem("homeyo_ot_cols") || 5);

async function otPost(path, body){
  // Direct InnerTube from a browser is CORS-blocked (verified on device
  // 2026-12-20); everything goes through the proxy with the user's session.
  let lastErr = null;
  for (const c of OT_CLIENTS){
    try {
      const target = "https://www.youtube.com/youtubei/v1/" + path + "?key=" + c.key + "&prettyPrint=false";
      const r = await proxyFetch(target, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ context: c.context, ...body })
      });
      if (!r.ok) throw new Error("HTTP " + r.status);
      return await r.json();
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error("request failed");
}
async function otSearchVideos(query){
  const json = await otPost("search", { query });
  return otCollect(json).flatMap(r => r.videos);
}
/* Logged-out WEB browse returns an empty home grid (verified via proxy
   2026-12-20), so the Home tab is rails built from searches, which work. */
const OT_HOME_RAILS = [
  { title: "Trending", query: "trending now" },
  { title: "Live now", query: "live stream now" },
  { title: "Music", query: "music videos" },
  { title: "News", query: "news today" },
  { title: "Sports", query: "sports highlights" },
  { title: "Gaming", query: "gaming videos" }
];
function otText(node){
  if (!node) return "";
  if (node.simpleText) return node.simpleText;
  if (Array.isArray(node.runs)) return node.runs.map(r => r.text || "").join("");
  return "";
}
function otVideo(v){
  if (!v || !v.videoId) return null;
  const title = otText(v.title);
  if (!title) return null;
  const badges = [];
  for (const b of (v.badges || [])) if (b.metadataBadgeRenderer && b.metadataBadgeRenderer.label) badges.push(b.metadataBadgeRenderer.label);
  const live = badges.some(x => /LIVE/i.test(x)) || (v.viewCountText && /watching/i.test(otText(v.viewCountText)) && !v.lengthText);
  const detailBits = [otText(v.shortViewCountText) || otText(v.viewCountText), otText(v.publishedTimeText)].filter(Boolean);
  return {
    id: v.videoId, title,
    channel: otText(v.shortBylineText) || otText(v.ownerText) || otText(v.longBylineText),
    detail: detailBits.join("  ·  "),
    duration: live ? "LIVE" : otText(v.lengthText),
    live,
    thumb: "https://i.ytimg.com/vi/" + v.videoId + "/hqdefault.jpg"
  };
}
function otCollect(json){
  // Returns rows: [{title, videos[]}] preserving rich-section titles where present.
  const rows = [{ title: "", videos: [] }];
  const seen = new Set();
  function pushVideo(v){
    const vid = otVideo(v);
    if (!vid || seen.has(vid.id)) return;
    seen.add(vid.id);
    rows[rows.length - 1].videos.push(vid);
  }
  function walk(node, depth){
    if (!node || typeof node !== "object" || depth > 40) return;
    if (Array.isArray(node)){ for (const n of node) walk(n, depth + 1); return; }
    if (node.richSectionRenderer){
      const sec = node.richSectionRenderer;
      const t = otText(sec.content && sec.content.richShelfRenderer && sec.content.richShelfRenderer.title) ||
                otText(sec.content && sec.content.shelfRenderer && sec.content.shelfRenderer.title);
      if (t) rows.push({ title: t, videos: [] });
      walk(sec, depth + 1); return;
    }
    if (node.videoRenderer){ pushVideo(node.videoRenderer); return; }
    if (node.compactVideoRenderer){ pushVideo(node.compactVideoRenderer); return; }
    if (node.gridVideoRenderer){ pushVideo(node.gridVideoRenderer); return; }
    if (node.playlistVideoRenderer){ pushVideo(node.playlistVideoRenderer); return; }
    for (const k of Object.keys(node)) walk(node[k], depth + 1);
  }
  walk(json, 0);
  return rows.filter(r => r.videos.length);
}
function otCard(v){
  const b = document.createElement("button");
  b.className = "ot-card"; b.type = "button";
  const thumb = document.createElement("div"); thumb.className = "ot-thumb";
  const img = document.createElement("img"); img.loading = "lazy"; img.src = v.thumb; img.alt = "";
  thumb.appendChild(img);
  if (v.duration){
    const badge = document.createElement("span");
    badge.className = "ot-badge" + (v.live ? " live" : "");
    badge.textContent = v.duration;
    thumb.appendChild(badge);
  }
  const text = document.createElement("div"); text.className = "ot-text";
  const t = document.createElement("div"); t.className = "ot-vtitle"; t.textContent = v.title;
  const ch = document.createElement("div"); ch.className = "ot-channel"; ch.textContent = v.channel || " ";
  const dt = document.createElement("div"); dt.className = "ot-detail"; dt.textContent = v.detail || " ";
  text.appendChild(t); text.appendChild(ch); text.appendChild(dt);
  b.appendChild(thumb); b.appendChild(text);
  b.addEventListener("click", () => otWatch(v));
  return b;
}
function otCardWidth(){
  const w = $("section-onetube").clientWidth || window.innerWidth;
  const cols = Math.max(2, Math.min(otCols, w < 560 ? 2 : w < 900 ? 3 : otCols));
  return Math.max(150, Math.min(340, Math.floor((w - 56 - 16 * (cols - 1)) / cols)));
}
function otLoading(){
  $("ot-content").innerHTML = '<div class="ot-spinner"></div>';
  $("ot-watch").hidden = true; $("ot-content").hidden = false;
}
function otMessage(title, detail, retry){
  const c = $("ot-content"); c.innerHTML = ""; c.hidden = false; $("ot-watch").hidden = true;
  const m = document.createElement("div"); m.className = "ot-message";
  const t = document.createElement("div"); t.className = "mt"; t.textContent = title;
  const d = document.createElement("div"); d.className = "md"; d.textContent = detail;
  m.appendChild(t); m.appendChild(d);
  if (retry){
    const b = document.createElement("button"); b.className = "ot-tab selected"; b.type = "button"; b.textContent = "Retry";
    b.addEventListener("click", () => otLoadTab(otTab));
    m.appendChild(b);
  }
  c.appendChild(m);
}
function otRenderRows(rows, fallbackTitle){
  const c = $("ot-content"); c.innerHTML = ""; c.hidden = false; $("ot-watch").hidden = true;
  if (!rows.length){ otMessage("Nothing here", "No videos came back for this tab.", true); return; }
  const w = otCardWidth();
  document.documentElement.style.setProperty("--ot-card-w", w + "px");
  for (const row of rows.slice(0, 8)){
    const sec = document.createElement("div"); sec.className = "ot-row";
    const h = document.createElement("h3"); h.textContent = row.title || fallbackTitle || "";
    if (h.textContent) sec.appendChild(h);
    const cards = document.createElement("div"); cards.className = "ot-cards";
    for (const v of row.videos.slice(0, 15)) cards.appendChild(otCard(v));
    sec.appendChild(cards); c.appendChild(sec);
  }
}
function otRenderGrid(videos){
  const c = $("ot-content"); c.innerHTML = ""; c.hidden = false; $("ot-watch").hidden = true;
  if (!videos.length){ otMessage("No results", "Nothing matched that search.", false); return; }
  const w = otCardWidth();
  const cols = Math.max(2, Math.round(($("section-onetube").clientWidth - 56 + 14) / (w + 14)));
  const grid = document.createElement("div"); grid.className = "ot-grid";
  grid.style.gridTemplateColumns = "repeat(" + cols + ", 1fr)";
  for (const v of videos.slice(0, 60)) grid.appendChild(otCard(v));
  c.appendChild(grid);
}
async function otLoadTab(id){
  otTab = id;
  document.querySelectorAll(".ot-tab").forEach(el => el.classList.toggle("selected", el.dataset.tab === id));
  const err = $("ot-error"); err.hidden = true;
  otLoading();
  const tab = OT_TABS.find(t => t.id === id);
  try {
    if (id === "home"){
      let firstErr = null;
      const rails = await Promise.all(OT_HOME_RAILS.map(async (rail) => {
        try { return { title: rail.title, videos: await otSearchVideos(rail.query) }; }
        catch (e) { if (!firstErr) firstErr = e; return { title: rail.title, videos: [] }; }
      }));
      const good = rails.filter(r => r.videos.length);
      if (!good.length && firstErr) throw firstErr;
      otRenderRows(good, "Home");
    } else {
      otRenderGrid(await otSearchVideos(tab.query));
    }
  } catch (e) {
    otMessage("Could not load OneTube", "The request failed (" + (e.message || "failed") + "). Check your connection and retry.", true);
  }
}
async function otSearch(q){
  if (!q) return;
  otTab = "search";
  document.querySelectorAll(".ot-tab").forEach(el => el.classList.remove("selected"));
  otLoading();
  try {
    otRenderGrid(await otSearchVideos(q));
  } catch (e) {
    otMessage("Search failed", "The request failed (" + (e.message || "failed") + ").", true);
  }
}
function otWatch(v){
  $("ot-content").hidden = true;
  const w = $("ot-watch"); w.hidden = false;
  $("ot-watch-title").textContent = v.title;
  $("ot-watch-channel").textContent = v.channel || "";
  $("ot-iframe").src = "https://www.youtube-nocookie.com/embed/" + v.id + "?autoplay=1&rel=0";
  window.scrollTo(0, 0);
}
function otTickClock(){
  const el = $("ot-clock");
  if (el) el.textContent = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}
function initOneTube(){
  otTickClock();
  if (otStarted) return;
  otStarted = true;
  const tabs = $("ot-tabs"); tabs.innerHTML = "";
  for (const t of OT_TABS){
    const b = document.createElement("button");
    b.className = "ot-tab" + (t.id === otTab ? " selected" : ""); b.type = "button";
    b.dataset.tab = t.id; b.textContent = t.label;
    b.addEventListener("click", () => otLoadTab(t.id));
    tabs.appendChild(b);
  }
  setInterval(otTickClock, 30000);
  otLoadTab("home");
}
$("ot-search-btn").addEventListener("click", () => {
  const f = $("ot-search-form");
  f.hidden = !f.hidden;
  if (!f.hidden) $("ot-search-input").focus();
});
$("ot-search-form").addEventListener("submit", (e) => {
  e.preventDefault();
  otSearch($("ot-search-input").value.trim());
});
$("ot-cols-btn").addEventListener("click", () => {
  otCols = otCols >= 5 ? 3 : otCols + 1;
  localStorage.setItem("homeyo_ot_cols", String(otCols));
  if (otTab === "home") otLoadTab("home");
});
$("ot-back").addEventListener("click", () => {
  $("ot-iframe").src = "";
  $("ot-watch").hidden = true; $("ot-content").hidden = false;
});

/* ---------------- Sports (W4) ----------------
   ESPN public JSON (no key, CORS open; proxy fallback via fetchTextSmart).
   Slate per DESIGN-SPEC S7: 8 leagues x today +/- 1 day, deduped,
   live-first sort. Watch matches a team against the Live TV channels. */
const SP_LEAGUES = [
  { id: "nfl", label: "NFL", path: "football/nfl" },
  { id: "nba", label: "NBA", path: "basketball/nba" },
  { id: "wnba", label: "WNBA", path: "basketball/wnba" },
  { id: "nhl", label: "NHL", path: "hockey/nhl" },
  { id: "mlb", label: "MLB", path: "baseball/mlb" },
  { id: "mls", label: "MLS", path: "soccer/usa.1" },
  { id: "epl", label: "EPL", path: "soccer/eng.1" },
  { id: "ucl", label: "Champions League", path: "soccer/uefa.champions" }
];
let spEvents = {}; // leagueId -> [event]
let spFilter = "all";
let spStarted = false;
let spActive = false;
let spChannelsTried = false;

function spDateStr(d){
  return d.getFullYear() + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0");
}
async function spLoadLeague(league){
  const seen = new Map();
  for (const off of [-1, 0, 1]){
    const d = new Date(); d.setDate(d.getDate() + off);
    try {
      const text = await fetchTextSmart("https://site.api.espn.com/apis/site/v2/sports/" + league.path + "/scoreboard?dates=" + spDateStr(d));
      const json = JSON.parse(text);
      for (const e of (json.events || [])) if (!seen.has(e.id)) seen.set(e.id, spEvent(e, league));
    } catch (err) { /* league day failed; others still load */ }
  }
  return [...seen.values()];
}
function spEvent(e, league){
  const comp = (e.competitions || [])[0] || {};
  const teams = (comp.competitors || []).map(c => ({
    name: (c.team || {}).displayName || "",
    short: (c.team || {}).shortDisplayName || "",
    logo: (c.team || {}).logo || "",
    score: c.score === undefined || c.score === null ? "" : String(c.score),
    homeAway: c.homeAway || ""
  })).sort((a, b) => (a.homeAway === "home" ? 0 : 1) - (b.homeAway === "home" ? 0 : 1));
  const st = (e.status || {}).type || {};
  return { id: e.id, league: league.id, leagueLabel: league.label, date: new Date(e.date),
           state: st.state || "pre", detail: st.shortDetail || st.detail || "", teams };
}
function spSortEvents(list){
  const rank = { in: 0, pre: 1, post: 2 };
  return list.sort((a, b) => {
    const r = rank[a.state] - rank[b.state];
    if (r) return r;
    return a.state === "post" ? b.date - a.date : a.date - b.date;
  });
}
async function spEnsureChannels(){
  if (tvChannels.length || spChannelsTried) return;
  spChannelsTried = true;
  tvStore();
  if (!tvPlaylists.length) return;
  try {
    const text = await fetchTextSmart(playlistM3uUrl(tvPlaylists[0]));
    tvChannels = parseM3U(text).channels;
  } catch (e) { /* matching just stays off */ }
}
/* Channel matching must stay off the main thread's critical path: a big
   IPTV playlist has 10k+ channels, and the first version rescanned all of
   them for every game, freezing the page (Jonas, 2026-12-20). Now: one
   inverted word index per channel list, candidates by mascot lookup only,
   and the result is cached on the event. */
let spWordIndex = null;
function spBuildIndex(){
  if (spWordIndex && spWordIndex.src === tvChannels) return spWordIndex.map;
  const map = new Map();
  for (const c of tvChannels){
    const words = new Set(c.name.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2));
    for (const w of words){
      if (!map.has(w)) map.set(w, []);
      map.get(w).push(c);
    }
  }
  spWordIndex = { src: tvChannels, map };
  return map;
}
function spMatchChannel(ev){
  if (!tvChannels.length) return null;
  if (ev._watch !== undefined) return ev._watch;
  const map = spBuildIndex();
  let best = null, bestScore = 0;
  const seen = new Set();
  for (const t of ev.teams){
    const mascot = t.name.toLowerCase().split(/\s+/).pop();
    if (!mascot || mascot.length <= 2) continue;
    const tokens = new Set((t.name + " " + t.short).toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2));
    for (const c of (map.get(mascot) || [])){
      if (seen.has(c)) continue;
      seen.add(c);
      const words = new Set(c.name.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2));
      let score = 0;
      for (const tok of tokens) if (words.has(tok)) score++;
      if (score > bestScore){ bestScore = score; best = c; }
    }
  }
  ev._watch = bestScore >= 1 ? best : null;
  return ev._watch;
}
function spCard(ev){
  const card = document.createElement("div"); card.className = "sp-card";
  for (const t of ev.teams){
    const row = document.createElement("div"); row.className = "sp-team";
    if (t.logo){ const img = document.createElement("img"); img.loading = "lazy"; img.src = t.logo; img.alt = ""; row.appendChild(img); }
    const nm = document.createElement("span"); nm.className = "tn"; nm.textContent = t.name;
    const sc = document.createElement("span"); sc.className = "ts";
    sc.textContent = ev.state === "pre" ? "" : t.score;
    row.appendChild(nm); row.appendChild(sc); card.appendChild(row);
  }
  const status = document.createElement("div"); status.className = "sp-status";
  if (ev.state === "in"){
    const dot = document.createElement("span"); dot.className = "sp-live-dot";
    const live = document.createElement("span"); live.className = "sp-live"; live.textContent = "LIVE";
    status.appendChild(dot); status.appendChild(live);
    status.appendChild(document.createTextNode(ev.detail || ""));
  } else if (ev.state === "pre"){
    status.textContent = ev.date.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" }) +
      " · " + ev.date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  } else {
    status.textContent = ev.detail || "Final";
  }
  card.appendChild(status);
  const chan = spMatchChannel(ev);
  if (chan){
    const b = document.createElement("button");
    b.className = "btn btn-ghost sp-watch"; b.type = "button";
    b.textContent = "Watch on " + chan.name;
    b.addEventListener("click", () => playLive(chan));
    card.appendChild(b);
  }
  return card;
}
function spRender(){
  const list = $("sp-list"); list.innerHTML = "";
  let any = false;
  for (const league of SP_LEAGUES){
    if (spFilter !== "all" && spFilter !== league.id) continue;
    const events = spSortEvents((spEvents[league.id] || []).slice());
    if (!events.length) continue;
    any = true;
    const h = document.createElement("div"); h.className = "sp-league"; h.textContent = league.label;
    list.appendChild(h);
    const grid = document.createElement("div"); grid.className = "sp-grid";
    for (const ev of events) grid.appendChild(spCard(ev));
    list.appendChild(grid);
  }
  if (!any) list.innerHTML = '<p class="muted">No games in the slate for this filter.</p>';
}
async function spLoad(){
  $("sp-status").textContent = "Loading scores…";
  await spEnsureChannels();
  const results = await Promise.all(SP_LEAGUES.map(async (l) => [l.id, await spLoadLeague(l)]));
  spEvents = {};
  let total = 0;
  for (const [id, evs] of results){ spEvents[id] = evs; total += evs.length; }
  $("sp-status").textContent = total + " games · updated " + new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) +
    (tvChannels.length ? " · channel matching on" : " · add a Live TV playlist to enable Watch matching");
  spRender();
}
function initSports(){
  if (!spStarted){
    spStarted = true;
    const chips = $("sp-chips"); chips.innerHTML = "";
    const all = [{ id: "all", label: "All" }, ...SP_LEAGUES];
    for (const l of all){
      const b = document.createElement("button");
      b.className = "sp-chip" + (l.id === spFilter ? " selected" : ""); b.type = "button";
      b.textContent = l.label; b.dataset.league = l.id;
      b.addEventListener("click", () => {
        spFilter = l.id;
        document.querySelectorAll(".sp-chip").forEach(el => el.classList.toggle("selected", el.dataset.league === l.id));
        spRender();
      });
      chips.appendChild(b);
    }
    $("sp-refresh").addEventListener("click", spLoad);
    setInterval(() => { if (spActive) spLoad(); }, 60000);
  }
  spLoad();
}

/* ---------------- Music (W5, YouTube music page) ----------------
   Jonas picked a YouTube music page over a Navidrome server
   (2026-12-20), then sent the native Nuvio One Music screenshots and
   said "Copy it." This module copies that interface: top tabs (Home,
   Explore, Library, Local, Search, Party, Integrations), square-card
   rail grids, Jump back in / Because-you-listened rails from local
   history, a persistent mini player, a full Now Playing screen
   (artwork mode with a Watch video toggle, seek, shuffle, repeat,
   favorite, radio, queue), and a Music settings screen whose Home
   rows manager hides/reorders rails, plus sleep timer and autoplay.
   Playback is the YouTube IFrame API with a plain-embed fallback for
   browsers that refuse autoplay. Ads ride along with the embed; the
   native app avoids them because it never uses the embed. */
const YM_RAIL_DEFS = [
  { id: "jump", title: "Jump back in" },
  { id: "quick", title: "Quick picks", query: "top songs 2026 official audio" },
  { id: "tophits", title: "Top hits", query: "top hits 2026 official music video" },
  { id: "new", title: "New releases", query: "new music releases this week official video" },
  { id: "videos", title: "Music videos", query: "official music videos 2026", wide: true },
  { id: "onrepeat", title: "On repeat" },
  { id: "recent", title: "Recently played" },
  { id: "hiphop", title: "Hip-Hop", query: "hip hop official audio 2026" },
  { id: "rnb", title: "R&B", query: "r&b official audio" },
  { id: "latin", title: "Latin", query: "latin music official video 2026" },
  { id: "throwbacks", title: "Throwbacks", query: "throwback hits official music video" }
];
const YM_TABS = ["Home", "Explore", "Library", "Local", "Search", "Party", "Integrations"];
const YM_GENRES = ["Hip-Hop", "R&B", "Pop", "Rock", "Country", "Latin", "Gospel", "Kompa", "Afrobeats", "Dance", "Jazz", "Throwbacks"];
const YM_HIST_KEY = "homeyo_ym_history";
const YM_FAV_KEY = "homeyo_ym_favs";
const YM_ROWS_KEY = "homeyo_ym_rows";
const YM_PREFS_KEY = "homeyo_ym_prefs";
let ymQueue = [];
let ymIndex = -1;
let ymStarted = false;
let ymPlayer = null;
let ymApiReady = false;
let ymPendingId = null;
let ymSeekTimer = null;
let ymRailCache = {};
let ymArtMode = true;
let ymPlayingSeen = false;
let ymFallback = false;
let ymShuffle = false;
let ymRepeat = false;
let ymSleepTimer = null;
let ymTab = "Home";
let ymNpOpen = false;

function ymStore(key, val){ localStorage.setItem(key, JSON.stringify(val)); }
function ymRead(key, dflt){ try { return JSON.parse(localStorage.getItem(key) || "null") ?? dflt; } catch (e) { return dflt; } }
function ymHistoryGet(){ return ymRead(YM_HIST_KEY, []); }
function ymHistoryAdd(v){
  let h = ymHistoryGet().filter(x => x.id !== v.id);
  h.unshift({ id: v.id, title: v.title, channel: v.channel, thumb: v.thumb, duration: v.duration || "", live: !!v.live });
  ymStore(YM_HIST_KEY, h.slice(0, 30));
}
function ymFavsGet(){ return ymRead(YM_FAV_KEY, []); }
function ymIsFav(id){ return ymFavsGet().some(f => f.id === id); }
function ymToggleFav(v){
  let f = ymFavsGet();
  if (f.some(x => x.id === v.id)) f = f.filter(x => x.id !== v.id);
  else f.unshift({ id: v.id, title: v.title, channel: v.channel, thumb: v.thumb, duration: v.duration || "", live: !!v.live });
  ymStore(YM_FAV_KEY, f.slice(0, 100));
  ymSyncFavBtn();
}
function ymPrefs(){ return Object.assign({ autoplay: true, sleep: 0 }, ymRead(YM_PREFS_KEY, {})); }
function ymRowPrefs(){
  const saved = ymRead(YM_ROWS_KEY, null);
  if (saved && Array.isArray(saved) && saved.length) return saved;
  return YM_RAIL_DEFS.map(d => ({ id: d.id, hidden: false }));
}
function ymFmt(sec){
  if (!isFinite(sec) || sec == null) return "0:00";
  sec = Math.max(0, Math.floor(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(s).padStart(2, "0");
}
function initMusic(){
  if (ymStarted){ return; }
  ymStarted = true;
  const tabs = $("ym-tabs"); tabs.innerHTML = "";
  for (const name of YM_TABS){
    const b = document.createElement("button");
    b.className = "ym-tab" + (name === ymTab ? " selected" : ""); b.type = "button"; b.textContent = name;
    b.addEventListener("click", () => ymShowTab(name));
    tabs.appendChild(b);
  }
  $("ym-settings-btn").addEventListener("click", () => ymShowTab("Settings"));
  $("ym-np-back").addEventListener("click", ymCloseNp);
  $("ym-next").addEventListener("click", () => ymStep(1));
  $("ym-prev").addEventListener("click", () => ymStep(-1));
  $("ym-mini-next").addEventListener("click", () => ymStep(1));
  $("ym-mini-prev").addEventListener("click", () => ymStep(-1));
  $("ym-mini-meta").addEventListener("click", ymOpenNp);
  $("ym-playbtn").addEventListener("click", ymTogglePlay);
  $("ym-mini-play").addEventListener("click", ymTogglePlay);
  $("ym-shuffle").addEventListener("click", () => { ymShuffle = !ymShuffle; $("ym-shuffle").classList.toggle("on", ymShuffle); });
  $("ym-repeat").addEventListener("click", () => { ymRepeat = !ymRepeat; $("ym-repeat").classList.toggle("on", ymRepeat); });
  $("ym-fav").addEventListener("click", () => { const v = ymQueue[ymIndex]; if (v) ymToggleFav(v); });
  $("ym-queue-btn").addEventListener("click", () => { $("ym-queue-wrap").hidden = !$("ym-queue-wrap").hidden; });
  $("ym-radio").addEventListener("click", async () => {
    const v = ymQueue[ymIndex];
    if (!v) return;
    const seed = (v.channel || v.title || "").split(/[-|·]/)[0].trim();
    try {
      const mix = await ymSearchCached(seed + " radio mix music");
      if (mix.length){ ymPlayQueue(mix, 0); }
    } catch (e) { /* radio is best-effort */ }
  });
  $("ym-vmode").addEventListener("click", () => { ymArtMode = !ymArtMode; ymApplyArtMode(); });
  $("ym-seek").addEventListener("input", () => {
    if (!ymPlayer || !ymPlayer.getDuration) return;
    const d = ymPlayer.getDuration();
    if (d > 0) ymPlayer.seekTo(d * Number($("ym-seek").value) / 1000, true);
  });
  ymShowTab("Home");
}
function ymShowTab(name){
  ymTab = name;
  document.querySelectorAll(".ym-tab").forEach(el => el.classList.toggle("selected", el.textContent === name));
  $("ym-home").innerHTML = ""; $("ym-list").innerHTML = ""; $("ym-status").textContent = "";
  if (name === "Home") ymRenderHome();
  else if (name === "Explore") ymRenderExplore();
  else if (name === "Library") ymRenderLibrary();
  else if (name === "Local") ymRenderLocal();
  else if (name === "Search") ymRenderSearch();
  else if (name === "Party") ymRenderParty();
  else if (name === "Integrations") ymRenderIntegrations();
  else if (name === "Settings") ymRenderSettings();
}
async function ymSearchCached(q){
  if (ymRailCache[q]) return ymRailCache[q];
  const v = await otSearchVideos(q);
  ymRailCache[q] = v;
  return v;
}
function ymRailEl(title, videos, wide){
  const wrap = document.createElement("div"); wrap.className = "ym-rail";
  const h = document.createElement("h3"); h.textContent = title; wrap.appendChild(h);
  const grid = document.createElement("div"); grid.className = "ym-grid";
  videos.slice(0, 6).forEach((v) => {
    const card = document.createElement("button");
    card.className = "ym-gcard" + (wide ? " wide" : ""); card.type = "button";
    const img = document.createElement("img"); img.loading = "lazy"; img.src = v.thumb; img.alt = "";
    const t = document.createElement("span"); t.className = "ct"; t.textContent = v.title;
    const c = document.createElement("span"); c.className = "cc"; c.textContent = v.channel || "";
    card.appendChild(img); card.appendChild(t); card.appendChild(c);
    card.addEventListener("click", () => ymPlayQueue(videos, videos.indexOf(v)));
    grid.appendChild(card);
  });
  wrap.appendChild(grid);
  return wrap;
}
async function ymRenderHome(){
  const home = $("ym-home"), status = $("ym-status");
  status.textContent = "Loading…";
  const hist = ymHistoryGet();
  const prefs = ymRowPrefs();
  let first = true;
  for (const row of prefs){
    if (row.hidden) continue;
    const def = YM_RAIL_DEFS.find(d => d.id === row.id);
    if (!def) continue;
    try {
      if (def.id === "jump"){ if (hist.length) home.appendChild(ymRailEl(def.title, hist, false)); }
      else if (def.id === "recent"){ if (hist.length) home.appendChild(ymRailEl(def.title, hist, false)); }
      else if (def.id === "onrepeat"){
        const counts = {};
        hist.forEach(h => { counts[h.channel || h.title] = (counts[h.channel || h.title] || 0) + 1; });
        if (hist.length >= 3) home.appendChild(ymRailEl(def.title, hist.slice(0, 6), false));
      }
      else {
        const videos = await ymSearchCached(def.query);
        if (videos.length) home.appendChild(ymRailEl(def.title, videos, def.wide));
      }
    } catch (e) { /* skip failed rail */ }
    if (first){ status.textContent = ""; first = false; }
    if (def.id === "quick" && hist.length){
      const seed = (hist[0].channel || hist[0].title || "").split(/[-|·]/)[0].trim();
      if (seed){
        try {
          const more = (await ymSearchCached("music like " + seed + " official")).filter(v => !hist.some(h => h.id === v.id));
          if (more.length >= 3) home.appendChild(ymRailEl("Because you listened to " + seed, more, false));
        } catch (e) { /* bonus rail */ }
      }
    }
  }
  if (!home.children.length && !hist.length) status.textContent = "Nothing loaded. Check the connection and reopen Music.";
  else status.textContent = "";
}
function ymRenderExplore(){
  const home = $("ym-home");
  const h = document.createElement("h3"); h.className = "ym-sect"; h.textContent = "Genres and moods";
  home.appendChild(h);
  const grid = document.createElement("div"); grid.className = "ym-genres";
  for (const g of YM_GENRES){
    const b = document.createElement("button");
    b.className = "ym-genre"; b.type = "button"; b.textContent = g;
    b.addEventListener("click", () => ymDoSearch(g + " music"));
    grid.appendChild(b);
  }
  home.appendChild(grid);
}
function ymRenderLibrary(){
  const home = $("ym-home");
  const favs = ymFavsGet(), hist = ymHistoryGet();
  const h1 = document.createElement("h3"); h1.className = "ym-sect"; h1.textContent = "Favorites"; home.appendChild(h1);
  if (favs.length) favs.forEach((v, i) => home.appendChild(ymRow(v, i, favs)));
  else home.appendChild(ymNote("Nothing hearted yet. Tap the heart on Now Playing."));
  const h2 = document.createElement("h3"); h2.className = "ym-sect"; h2.textContent = "Recently played"; home.appendChild(h2);
  if (hist.length) hist.forEach((v, i) => home.appendChild(ymRow(v, i, hist)));
  else home.appendChild(ymNote("Play something and it will show up here."));
}
function ymRenderLocal(){
  $("ym-home").appendChild(ymNote("Local files live in the native app on this phone. The web app streams, it does not store music files."));
}
function ymRenderSearch(){
  const home = $("ym-home");
  const form = document.createElement("form");
  form.id = "ym-search-form";
  const input = document.createElement("input");
  input.id = "ym-search"; input.type = "search"; input.placeholder = "Search songs, artists";
  const btn = document.createElement("button");
  btn.className = "btn btn-primary"; btn.type = "submit"; btn.textContent = "Search";
  form.appendChild(input); form.appendChild(btn);
  form.addEventListener("submit", (e) => { e.preventDefault(); const q = input.value.trim(); if (q) ymDoSearch(q + " music"); });
  home.appendChild(form);
}
async function ymDoSearch(q){
  const status = $("ym-status"), list = $("ym-list");
  $("ym-home").innerHTML = "";
  status.textContent = "Searching…"; list.innerHTML = "";
  try {
    const videos = await otSearchVideos(q);
    status.textContent = videos.length + " results";
    if (!videos.length){ list.innerHTML = '<p class="muted">Nothing came back for that.</p>'; return; }
    videos.slice(0, 50).forEach((v, i) => list.appendChild(ymRow(v, i, videos)));
  } catch (e) { status.textContent = "Search failed: " + (e.message || "failed"); }
}
async function ymRenderParty(){
  const home = $("ym-home"), status = $("ym-status");
  status.textContent = "Loading…";
  const rails = [
    { title: "Party starters", query: "party hits official music video" },
    { title: "Dance floor", query: "dance hits 2026 official video" },
    { title: "Kompa and Afro", query: "kompa afro party mix music" }
  ];
  let first = true;
  for (const r of rails){
    try { const v = await ymSearchCached(r.query); if (v.length) home.appendChild(ymRailEl(r.title, v, false)); } catch (e) {}
    if (first){ status.textContent = ""; first = false; }
  }
}
function ymRenderIntegrations(){
  const home = $("ym-home");
  const email = ($("settings-email") && $("settings-email").textContent) || "";
  const items = [
    ["YouTube (OneTube pipe)", "Connected. Music search and playback run through the same proxy as OneTube."],
    ["Homeyo account", email ? "Signed in as " + email + ". Favorites and history are stored in this browser." : "Signed in. Favorites and history are stored in this browser."],
    ["Navidrome", "Not connected. You chose YouTube music over running a server (2026-12-20)."]
  ];
  for (const [name, desc] of items){
    const row = document.createElement("div"); row.className = "ym-integ";
    const t = document.createElement("div"); t.className = "t"; t.textContent = name;
    const d = document.createElement("div"); d.className = "d"; d.textContent = desc;
    row.appendChild(t); row.appendChild(d); home.appendChild(row);
  }
}
function ymRenderSettings(){
  const home = $("ym-home");
  const prefs = ymPrefs();
  const h = document.createElement("h3"); h.className = "ym-sect"; h.textContent = "Playback"; home.appendChild(h);
  const auto = document.createElement("label"); auto.className = "ym-setrow";
  auto.innerHTML = "<span>Autoplay next track</span>";
  const autoCb = document.createElement("input"); autoCb.type = "checkbox"; autoCb.checked = !!prefs.autoplay;
  autoCb.addEventListener("change", () => { const p = ymPrefs(); p.autoplay = autoCb.checked; ymStore(YM_PREFS_KEY, p); });
  auto.appendChild(autoCb); home.appendChild(auto);
  const sleepRow = document.createElement("label"); sleepRow.className = "ym-setrow";
  sleepRow.innerHTML = "<span>Sleep timer</span>";
  const sel = document.createElement("select");
  for (const [val, label] of [[0, "Off"], [15, "15 min"], [30, "30 min"], [60, "60 min"]]){
    const o = document.createElement("option"); o.value = String(val); o.textContent = label;
    if (Number(prefs.sleep) === val) o.selected = true;
    sel.appendChild(o);
  }
  sel.addEventListener("change", () => {
    const p = ymPrefs(); p.sleep = Number(sel.value); ymStore(YM_PREFS_KEY, p); ymArmSleep();
  });
  sleepRow.appendChild(sel); home.appendChild(sleepRow);
  const h2 = document.createElement("h3"); h2.className = "ym-sect"; h2.textContent = "Home rows"; home.appendChild(h2);
  const rows = ymRowPrefs();
  rows.forEach((row, idx) => {
    const def = YM_RAIL_DEFS.find(d => d.id === row.id);
    if (!def) return;
    const el = document.createElement("div"); el.className = "ym-rowpref";
    const name = document.createElement("span"); name.className = "n"; name.textContent = def.title;
    const up = document.createElement("button"); up.className = "mu-btn sm"; up.type = "button"; up.textContent = "↑";
    up.addEventListener("click", () => { if (idx > 0){ [rows[idx - 1], rows[idx]] = [rows[idx], rows[idx - 1]]; ymStore(YM_ROWS_KEY, rows); ymRenderSettings(); } });
    const down = document.createElement("button"); down.className = "mu-btn sm"; down.type = "button"; down.textContent = "↓";
    down.addEventListener("click", () => { if (idx < rows.length - 1){ [rows[idx + 1], rows[idx]] = [rows[idx], rows[idx + 1]]; ymStore(YM_ROWS_KEY, rows); ymRenderSettings(); } });
    const hide = document.createElement("button"); hide.className = "btn btn-ghost sm"; hide.type = "button"; hide.textContent = row.hidden ? "Show" : "Hide";
    hide.addEventListener("click", () => { row.hidden = !row.hidden; ymStore(YM_ROWS_KEY, rows); ymRenderSettings(); });
    el.appendChild(name); el.appendChild(up); el.appendChild(down); el.appendChild(hide);
    home.appendChild(el);
  });
  const note = ymNote("Downloads, equalizer and audio quality from the native settings cannot exist on top of a YouTube embed in a browser, so they are not listed here.");
  home.appendChild(note);
}
function ymNote(text){
  const p = document.createElement("p"); p.className = "muted"; p.textContent = text; return p;
}
function ymArmSleep(){
  if (ymSleepTimer){ clearTimeout(ymSleepTimer); ymSleepTimer = null; }
  const mins = Number(ymPrefs().sleep || 0);
  if (mins > 0){
    ymSleepTimer = setTimeout(() => {
      if (ymPlayer && ymPlayer.pauseVideo) ymPlayer.pauseVideo();
      else ymFallbackCommand("pauseVideo");
    }, mins * 60 * 1000);
  }
}
function ymRow(v, i, list){
  const row = document.createElement("div");
  row.className = "ym-row"; row.setAttribute("role", "button"); row.dataset.idx = String(i);
  const img = document.createElement("img"); img.loading = "lazy"; img.src = v.thumb; img.alt = "";
  const tt = document.createElement("span"); tt.className = "tt";
  const t = document.createElement("span"); t.className = "t"; t.textContent = v.title;
  const a = document.createElement("span"); a.className = "a"; a.textContent = v.channel || "";
  tt.appendChild(t); tt.appendChild(a);
  const dur = document.createElement("span"); dur.className = "dur"; dur.textContent = v.live ? "LIVE" : (v.duration || "");
  row.appendChild(img); row.appendChild(tt); row.appendChild(dur);
  row.addEventListener("click", () => ymPlayQueue(list, i));
  return row;
}
function ymEnsureApi(){
  if (window.YT && YT.Player){ ymApiReady = true; return; }
  if (document.getElementById("yt-api")) return;
  const tag = document.createElement("script");
  tag.id = "yt-api"; tag.src = "https://www.youtube.com/iframe_api";
  document.head.appendChild(tag);
  window.onYouTubeIframeAPIReady = () => {
    ymApiReady = true;
    if (ymPendingId){ const id = ymPendingId; ymPendingId = null; ymCreatePlayer(id); }
  };
}
function ymCreatePlayer(id){
  ymPlayingSeen = false;
  ymPlayer = new YT.Player("ym-yt", {
    host: "https://www.youtube-nocookie.com",
    width: "100%", height: "100%",
    videoId: id,
    playerVars: { autoplay: 1, rel: 0, playsinline: 1 },
    events: {
      onReady: (e) => { try { e.target.playVideo(); } catch (err) {} ymArmWatchdog(); },
      onStateChange: (e) => {
        if (e.data === YT.PlayerState.ENDED){ ymOnEnded(); return; }
        if (e.data === YT.PlayerState.PLAYING){ ymPlayingSeen = true; $("ym-note").hidden = true; }
        ymSetPlayIcons(e.data === YT.PlayerState.PLAYING);
        ymSeekLoop(e.data === YT.PlayerState.PLAYING);
      }
    }
  });
}
function ymOnEnded(){
  if (ymRepeat){
    if (ymPlayer && ymPlayer.seekTo){ ymPlayer.seekTo(0, true); ymPlayer.playVideo(); }
    return;
  }
  if (!ymPrefs().autoplay) return;
  if (ymShuffle && ymQueue.length > 1){
    let n = ymIndex;
    while (n === ymIndex) n = Math.floor(Math.random() * ymQueue.length);
    ymPlayQueue(ymQueue, n, ymNpOpen);
    return;
  }
  ymStep(1);
}
function ymSetPlayIcons(playing){
  $("ym-playbtn").textContent = playing ? "⏸" : "▶";
  $("ym-mini-play").textContent = playing ? "⏸" : "▶";
}
function ymTogglePlay(){
  if (ymFallback){
    const playing = $("ym-playbtn").textContent === "⏸";
    ymFallbackCommand(playing ? "pauseVideo" : "playVideo");
    ymSetPlayIcons(!playing);
    return;
  }
  if (!ymPlayer || !ymPlayer.getPlayerState) return;
  const st = ymPlayer.getPlayerState();
  if (st === 1) ymPlayer.pauseVideo(); else ymPlayer.playVideo();
}
function ymArmWatchdog(){
  const v = ymQueue[ymIndex];
  if (!v) return;
  setTimeout(() => {
    if (ymPlayingSeen || ymFallback) return;
    if (!ymPlayer || !ymPlayer.getPlayerState) return;
    const st = ymPlayer.getPlayerState();
    if (st !== YT.PlayerState.PLAYING){
      ymFallback = true;
      try { ymPlayer.destroy(); } catch (e) {}
      ymPlayer = null;
      const wrap = $("ym-yt");
      wrap.innerHTML = "";
      const ifr = document.createElement("iframe");
      ifr.id = "ym-fallback-frame";
      ifr.src = "https://www.youtube-nocookie.com/embed/" + v.id + "?autoplay=1&rel=0&enablejsapi=1&playsinline=1";
      ifr.allow = "autoplay; encrypted-media; picture-in-picture";
      ifr.allowFullscreen = true;
      wrap.appendChild(ifr);
      ymSetPlayIcons(false);
      ymApplyArtMode();
      const note = $("ym-note");
      note.textContent = "This browser will not autoplay: tap the play button in the video once to start the music.";
      note.hidden = false;
    }
  }, 3000);
}
function ymFallbackCommand(func){
  const ifr = document.getElementById("ym-fallback-frame");
  if (ifr && ifr.contentWindow) ifr.contentWindow.postMessage(JSON.stringify({ event: "command", func: func, args: "" }), "*");
}
function ymApplyArtMode(){
  const show = ymArtMode && !ymFallback;
  $("ym-art").style.display = show ? "block" : "none";
  $("ym-vmode").textContent = ymArtMode ? "Watch video" : "Artwork";
}
function ymSeekLoop(on){
  if (ymSeekTimer){ clearInterval(ymSeekTimer); ymSeekTimer = null; }
  if (!on) return;
  ymSeekTimer = setInterval(() => {
    if (!ymPlayer || !ymPlayer.getCurrentTime) return;
    const cur = ymPlayer.getCurrentTime() || 0, dur = ymPlayer.getDuration() || 0;
    $("ym-cur").textContent = ymFmt(cur);
    $("ym-dur").textContent = ymFmt(dur);
    if (dur > 0 && document.activeElement !== $("ym-seek")) $("ym-seek").value = String(Math.round(cur / dur * 1000));
  }, 500);
}
function ymSyncFavBtn(){
  const v = ymQueue[ymIndex];
  $("ym-fav").textContent = v && ymIsFav(v.id) ? "♥" : "♡";
  $("ym-fav").classList.toggle("on", !!(v && ymIsFav(v.id)));
}
function ymOpenNp(){
  showSection("music");
  ymNpOpen = true;
  $("ym-player-wrap").hidden = false;
  $("ym-view").hidden = true;
  $("ym-tabs").hidden = true;
  $("ym-mini").hidden = true;
  window.scrollTo(0, 0);
}
function ymCloseNp(){
  ymNpOpen = false;
  $("ym-player-wrap").hidden = true;
  $("ym-view").hidden = false;
  $("ym-tabs").hidden = false;
  if (ymQueue.length) $("ym-mini").hidden = false;
}
function ymPlayQueue(list, i, openNp = true){
  ymQueue = list; ymIndex = i;
  const v = list[i];
  if (!v) return;
  ymHistoryAdd(v);
  $("ym-art").src = v.thumb || "";
  ymApplyArtMode();
  $("ym-now").textContent = v.title;
  $("ym-now-sub").textContent = v.channel || "";
  $("ym-mini-title").textContent = v.title;
  $("ym-mini-artist").textContent = v.channel || "";
  $("ym-mini-art").src = v.thumb || "";
  $("ym-cur").textContent = "0:00"; $("ym-seek").value = "0";
  ymSyncFavBtn();
  ymRenderQueue();
  ymArmSleep();
  if (ymFallback){
    const ifr = document.getElementById("ym-fallback-frame");
    if (ifr) ifr.src = "https://www.youtube-nocookie.com/embed/" + v.id + "?autoplay=1&rel=0&enablejsapi=1&playsinline=1";
    ymSetPlayIcons(false);
    $("ym-note").hidden = false;
  }
  else if (ymPlayer && ymPlayer.loadVideoById){
    ymPlayingSeen = false;
    ymPlayer.loadVideoById(v.id);
    try { ymPlayer.playVideo(); } catch (e) {}
    ymArmWatchdog();
  }
  else if (ymApiReady) ymCreatePlayer(v.id);
  else { ymPendingId = v.id; ymEnsureApi(); }
  if (openNp) ymOpenNp();
  else if (!ymNpOpen && ymQueue.length) $("ym-mini").hidden = false;
}
function ymRenderQueue(){
  const q = $("ym-queue"); q.innerHTML = "";
  ymQueue.forEach((v, i) => {
    if (i === ymIndex) return;
    const row = ymRow(v, i, ymQueue);
    if (i < ymIndex) row.classList.add("played");
    q.appendChild(row);
  });
  if (!q.children.length) q.innerHTML = '<p class="muted">Nothing else in this list.</p>';
}
function ymStep(dir){
  const next = ymIndex + dir;
  if (next < 0 || next >= ymQueue.length) return;
  ymPlayQueue(ymQueue, next, ymNpOpen);
}

/* ---------------- Search + Library (post-plan, the last two stubs) ----------------
   Search queries every addon's catalogs with the Stremio search extra
   (direct first, proxy fallback via fetchTextSmart) and groups results
   by type. Library reads/writes the account's library_items table, the
   same one the native app syncs, and the detail page gets an
   Add/Remove Library toggle so web and native stay in step. */
let seStarted = false;
function initSearch(){
  if (seStarted) return;
  seStarted = true;
  $("se-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const q = $("se-q").value.trim();
    if (q) seSearch(q);
  });
}
async function seSearch(q){
  const status = $("se-status"), results = $("se-results");
  results.innerHTML = ""; status.textContent = "Searching your addons…";
  if (!addons.length) await loadAddons();
  const jobs = [];
  for (const a of addons){
    if (!a.manifest || !Array.isArray(a.manifest.catalogs)) continue;
    const cats = a.manifest.catalogs;
    const marked = cats.filter(c => (c.extra || []).some(e => e.name === "search"));
    for (const cat of (marked.length ? marked : cats)){
      jobs.push((async () => {
        try {
          const text = await fetchTextSmart(endpoint(a, "catalog/" + cat.type + "/" + cat.id + "/search=" + encodeURIComponent(q) + ".json"));
          const data = JSON.parse(text);
          return (data && data.metas) || [];
        } catch (e) { return []; }
      })());
    }
  }
  const all = (await Promise.all(jobs)).flat();
  const seen = new Set(), byType = {};
  for (const m of all){
    if (!m || !m.id) continue;
    if (m.type === "tv") m = { ...m, type: "series" };
    const key = (m.type || "") + ":" + m.id;
    if (seen.has(key)) continue;
    seen.add(key);
    (byType[m.type || "other"] = byType[m.type || "other"] || []).push(m);
  }
  const total = Object.values(byType).reduce((n, arr) => n + arr.length, 0);
  status.textContent = total ? total + " results for “" + q + "”" : "No results for “" + q + "” in your addons.";
  for (const [type, items] of Object.entries(byType)){
    const { section, rail } = railSection(type === "movie" ? "Movies" : type === "series" ? "Shows" : type);
    for (const m of items.slice(0, 30)) rail.appendChild(posterCard(m));
    results.appendChild(section);
  }
}
async function libLoad(){
  const status = $("lib-status"), list = $("lib-list");
  const uid = await w6UserId();
  if (!uid) return;
  status.textContent = "Loading…"; list.innerHTML = "";
  const { data, error } = await client.from("library_items").select("*").order("added_at", { ascending: false });
  if (error){ status.textContent = "Library failed to load: " + error.message; return; }
  const items = data || [];
  status.textContent = items.length ? items.length + " saved" : "Nothing saved yet. Open any title and tap Add to Library; it syncs with the native app.";
  const byType = {};
  for (const it of items) (byType[it.content_type || "other"] = byType[it.content_type || "other"] || []).push(it);
  for (const [type, arr] of Object.entries(byType)){
    const { section, rail } = railSection(type === "movie" ? "Movies" : type === "series" ? "Shows" : type);
    for (const it of arr){
      rail.appendChild(posterCard({ id: it.content_id, type: it.content_type, name: it.name, poster: it.poster, releaseInfo: it.release_info }));
    }
    list.appendChild(section);
  }
}
async function libAttachButton(info, meta, type){
  const uid = await w6UserId();
  if (!uid || !meta || !meta.id) return;
  const btn = document.createElement("button");
  btn.className = "btn btn-ghost"; btn.type = "button"; btn.textContent = "Checking library…";
  info.appendChild(btn);
  const check = await client.from("library_items").select("content_id").eq("content_id", meta.id).limit(1);
  let inLib = !!(check.data && check.data.length);
  const paint = () => { btn.textContent = inLib ? "✓ In Library · Remove" : "+ Add to Library"; };
  paint();
  btn.addEventListener("click", async () => {
    btn.disabled = true;
    if (inLib){
      await client.from("library_items").delete().eq("user_id", uid).eq("content_id", meta.id);
      inLib = false;
    } else {
      await client.from("library_items").insert({
        user_id: uid, content_id: meta.id, content_type: type,
        name: meta.name || "", poster: meta.poster || "", background: meta.background || "",
        logo: meta.logo || "", description: meta.description || "",
        release_info: meta.releaseInfo || meta.year || "", imdb_rating: meta.imdbRating ? String(meta.imdbRating) : null,
        genres: meta.genres || []
      });
      inLib = true;
    }
    btn.disabled = false; paint();
  });
}

/* ---------------- Plugins + TorBox (W6) ----------------
   Plugins: repo manager against the account's plugin_repos /
   plugin_providers tables (the same tables the native app uses, empty
   until Jonas adds a repo). Adding a repo fetches its manifest
   (direct, proxy fallback) and registers the providers it lists;
   enable/disable writes plugin_providers.enabled. If the manifest
   cannot be read from a browser, the repo is still saved for the
   native app and the row says so.
   TorBox: API key in localStorage (browser only). Calls go direct
   first, then through the proxy with the key in x-target-auth, which
   proxy v3 forwards as the target's Authorization header. */
let w6Started = false;
const TB_KEY = "homeyo_torbox_key";

async function w6UserId(){
  const { data } = await client.auth.getSession();
  return data && data.session ? data.session.user.id : null;
}
function initPluginsTorBox(){
  if (!w6Started){
    w6Started = true;
    $("pl-form").addEventListener("submit", plAddRepo);
    $("ad-form").addEventListener("submit", adAddAddon);
    $("tb-form").addEventListener("submit", tbConnect);
    $("tb-disconnect").addEventListener("click", () => {
      localStorage.removeItem(TB_KEY);
      $("tb-main").hidden = true; $("tb-setup").hidden = false;
    });
  }
  plLoad();
  tbInit();
}
/* ----- Plugins ----- */
function plExtractProviders(json){
  if (!json) return [];
  if (Array.isArray(json)) return json;
  if (Array.isArray(json.providers)) return json.providers;
  if (Array.isArray(json.plugins)) return json.plugins;
  if (json.provider) return [json.provider];
  return [];
}
async function plLoad(){
  const status = $("pl-status"), wrap = $("pl-repos");
  const uid = await w6UserId();
  if (!uid) return;
  status.textContent = "Loading…"; wrap.innerHTML = "";
  const reposRes = await client.from("plugin_repos").select("*").order("position", { ascending: true });
  const provRes = await client.from("plugin_providers").select("*");
  if (reposRes.error){ status.textContent = "Plugins failed to load: " + reposRes.error.message; return; }
  const repos = reposRes.data || [];
  const provs = provRes.data || [];
  status.textContent = repos.length ? "" : "No plugin repos yet. Add one above.";
  for (const repo of repos){
    const box = document.createElement("div"); box.className = "pl-repo";
    const head = document.createElement("div"); head.className = "pl-head";
    const name = document.createElement("span"); name.className = "pl-name"; name.textContent = repo.name || repo.url;
    const del = document.createElement("button"); del.className = "btn btn-ghost sm"; del.type = "button"; del.textContent = "Remove";
    del.addEventListener("click", () => plRemoveRepo(repo));
    head.appendChild(name); head.appendChild(del); box.appendChild(head);
    const url = document.createElement("div"); url.className = "pl-url"; url.textContent = repo.url;
    box.appendChild(url);
    const mine = provs.filter(p => p.repo_url === repo.url);
    if (!mine.length){
      const n = document.createElement("p"); n.className = "muted";
      n.textContent = "No providers registered from this repo in the browser. The native app may still read it.";
      box.appendChild(n);
    }
    for (const p of mine){
      const row = document.createElement("label"); row.className = "pl-prov";
      const cb = document.createElement("input"); cb.type = "checkbox"; cb.checked = !!p.enabled;
      cb.addEventListener("change", async () => {
        await client.from("plugin_providers").update({ enabled: cb.checked, updated_at: new Date().toISOString() })
          .eq("user_id", uid).eq("repo_url", p.repo_url).eq("provider_id", p.provider_id);
      });
      const nm = document.createElement("span"); nm.textContent = p.provider_id;
      row.appendChild(cb); row.appendChild(nm); box.appendChild(row);
    }
    wrap.appendChild(box);
  }
}
async function plAddRepo(e){
  e.preventDefault();
  const err = $("pl-error"); err.hidden = true;
  const url = $("pl-url").value.trim();
  const uid = await w6UserId();
  if (!url || !uid) return;
  let name = "";
  try { name = new URL(url).hostname; } catch (e2) { err.textContent = "That does not look like a URL."; err.hidden = false; return; }
  let providers = [];
  let manifestName = "";
  try {
    const text = await fetchTextSmart(url);
    const json = JSON.parse(text);
    providers = plExtractProviders(json);
    manifestName = (json && json.name) || "";
  } catch (e2) { /* saved anyway for the native app */ }
  const posRes = await client.from("plugin_repos").select("position").order("position", { ascending: false }).limit(1);
  const position = posRes.data && posRes.data.length ? (posRes.data[0].position + 1) : 0;
  const ins = await client.from("plugin_repos").insert({ user_id: uid, url: url, name: manifestName || name, position: position });
  if (ins.error){ err.textContent = "Could not save the repo: " + ins.error.message; err.hidden = false; return; }
  if (providers.length){
    await client.from("plugin_providers").delete().eq("user_id", uid).eq("repo_url", url);
    const rows = providers.map(p => ({
      user_id: uid, repo_url: url,
      provider_id: String(p.id || p.name || p.url || "provider"),
      enabled: true
    }));
    await client.from("plugin_providers").insert(rows);
  }
  $("pl-url").value = "";
  plLoad();
}
async function plRemoveRepo(repo){
  const uid = await w6UserId();
  if (!uid) return;
  await client.from("plugin_providers").delete().eq("user_id", uid).eq("repo_url", repo.url);
  await client.from("plugin_repos").delete().eq("user_id", uid).eq("url", repo.url);
  plLoad();
}
/* ----- TorBox ----- */
function tbKey(){ return localStorage.getItem(TB_KEY) || ""; }
async function tbApi(path){
  const key = tbKey();
  if (!key) throw new Error("no key");
  const url = "https://api.torbox.app/v1/api" + path;
  let r;
  try {
    r = await fetch(url, { headers: { "Authorization": "Bearer " + key } });
  } catch (e) {
    r = await proxyFetch(url, { method: "GET", headers: { "x-target-auth": "Bearer " + key } });
  }
  const json = await r.json().catch(() => null);
  if (!json || json.success === false) throw new Error((json && (json.detail || json.error)) || ("HTTP " + r.status));
  return json.data;
}
function tbSize(bytes){
  if (!bytes && bytes !== 0) return "";
  const u = ["B", "KB", "MB", "GB", "TB"];
  let i = 0, n = bytes;
  while (n >= 1024 && i < u.length - 1){ n /= 1024; i++; }
  return n.toFixed(n >= 100 ? 0 : 1) + " " + u[i];
}
async function tbInit(){
  const connected = !!tbKey();
  $("tb-setup").hidden = connected;
  $("tb-main").hidden = !connected;
  if (connected) tbLoadAccount();
}
async function tbConnect(e){
  e.preventDefault();
  const err = $("tb-error"); err.hidden = true;
  const key = $("tb-key").value.trim();
  if (!key) return;
  localStorage.setItem(TB_KEY, key);
  try {
    await tbLoadAccount();
    $("tb-setup").hidden = true; $("tb-main").hidden = false;
    $("tb-key").value = "";
  } catch (ex) {
    localStorage.removeItem(TB_KEY);
    err.textContent = "TorBox rejected that key or could not be reached: " + ex.message;
    err.hidden = false;
  }
}
async function tbLoadAccount(){
  const acc = $("tb-account"), status = $("tb-status"), files = $("tb-files");
  status.textContent = "Loading TorBox…"; files.innerHTML = "";
  const me = await tbApi("/user/me");
  const planNames = { 0: "Free", 1: "Essential", 2: "Pro", 3: "Pro+" };
  acc.textContent = "Connected" + (me && me.email ? " as " + me.email : "") +
    (me && me.plan != null ? " · Plan: " + (planNames[me.plan] || me.plan) : "");
  try {
    const list = await tbApi("/torrents/mylist");
    const items = Array.isArray(list) ? list : [];
    status.textContent = items.length + " torrents in TorBox";
    for (const it of items.slice(0, 50)){
      const row = document.createElement("div"); row.className = "tb-file";
      const nm = document.createElement("span"); nm.className = "n"; nm.textContent = it.name || it.hash || "torrent";
      const meta = document.createElement("span"); meta.className = "m";
      meta.textContent = tbSize(it.size) + (it.download_state ? " · " + it.download_state : "") +
        (it.progress != null ? " · " + Math.round(it.progress * (it.progress <= 1 ? 100 : 1)) + "%" : "");
      row.appendChild(nm); row.appendChild(meta); files.appendChild(row);
    }
    if (!items.length) files.innerHTML = '<p class="muted">No torrents yet.</p>';
  } catch (e) {
    status.textContent = "Account loaded. File list failed: " + e.message;
  }
}

/* ---------------- Auth ---------------- */
$("sign-in-form").addEventListener("submit", async (e) => {
  e.preventDefault(); showAuthError("");
  const status = $("auth-status"); status.hidden = false; status.textContent = "Signing in…";
  const { error } = await client.auth.signInWithPassword({
    email: $("email").value.trim(), password: $("password").value
  });
  status.hidden = true;
  if (error) showAuthError(error.message);
});
$("sign-out").addEventListener("click", async () => { await client.auth.signOut(); });

let loadedForUser = null;
function render(sess){
  session = sess;
  const signedIn = !!sess;
  authView.hidden = signedIn;
  appView.hidden = !signedIn;
  $("sidebar").hidden = !signedIn;
  $("bottombar").hidden = !signedIn;
  if (signedIn){
    $("settings-email").textContent = sess.user.email || "";
    showSection("home"); showView("home");
    if (loadedForUser !== sess.user.id){ loadedForUser = sess.user.id; loadAddons(); }
  } else { loadedForUser = null; }
}
buildNav();
/* W7: service worker registration (network-first shell, see sw.js). */
if ("serviceWorker" in navigator){
  window.addEventListener("load", () => { navigator.serviceWorker.register("sw.js").catch(() => {}); });
}
client.auth.onAuthStateChange((_e, sess) => render(sess));
client.auth.getSession().then(({ data }) => render(data.session));
