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
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>'
};
function icon(name){
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + ICONS[name] + "</svg>";
}
const NAV = [
  { id: "home", label: "Home", icon: "home" },
  { id: "search", label: "Search", icon: "search", phase: "Search arrives with the Discover phase, after Live TV." },
  { id: "library", label: "Library", icon: "library", phase: "Library arrives in a later phase. Your library items already sync from the iOS app." },
  { id: "livetv", label: "Live TV", icon: "livetv", phase: "Live TV is the next phase (W2): M3U and Xtream playlists with the guide grid." },
  { id: "sports", label: "Sports", icon: "sports", phase: "Sports arrives in phase W4, with the same ESPN data as the iOS app." },
  { divider: true },
  { id: "onetube", label: "OneTube", icon: "onetube", phase: "OneTube arrives in phase W3, with YouTube embeds." },
  { id: "music", label: "Music", icon: "music", phase: "Music arrives in phase W5, starting with Navidrome." }
];
const NAV_BOTTOM = [{ id: "settings", label: "Settings", icon: "settings" }];
const BAR = ["home", "livetv", "onetube", "music", "settings"];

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
  const other = $("section-other");
  if (id !== "home" && id !== "settings"){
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
  const rows = (data || []).filter(r => r.enabled !== false);
  addons = rows.map(r => ({ url: r.url, ...parseAddonUrl(r.url), manifest: null, manifestError: "" }));

  for (const a of addons){
    const li = document.createElement("li");
    const nameEl = document.createElement("div"); nameEl.className = "name"; nameEl.textContent = a.url;
    const urlEl = document.createElement("div"); urlEl.className = "url"; urlEl.textContent = "Loading manifest…";
    li.appendChild(nameEl); li.appendChild(urlEl); addonsList.appendChild(li);
    a._nameEl = nameEl; a._statusEl = urlEl;
  }
  if (!addons.length){ homeStatus.textContent = "No addons on this account yet. Add them in the iOS app and they will show up here."; return; }

  await Promise.all(addons.map(async (a) => {
    try {
      a.manifest = await fetchJSON(a.manifestUrl);
      a._nameEl.textContent = a.manifest.name || a.url;
      a._statusEl.textContent = (a.manifest.version ? "v" + a.manifest.version + " · " : "") + a.url;
    } catch (e) {
      a.manifestError = e.message || "fetch failed";
      a._statusEl.textContent = "Manifest could not be read (" + a.manifestError + "). It may block browser access.";
    }
  }));

  homeStatus.textContent = "";
  await loadContinueWatching();
  await loadCatalogs();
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
$("player-close").addEventListener("click", () => {
  const video = $("player");
  video.pause(); writeProgress(false);
  if (hls){ hls.destroy(); hls = null; }
  $("player-overlay").hidden = true;
  loadContinueWatching();
});
$("detail-back").addEventListener("click", () => showView("home"));
$("streams-back").addEventListener("click", () => showView(currentMeta ? "detail" : "home"));
$("reload-addons").addEventListener("click", loadAddons);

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
client.auth.onAuthStateChange((_e, sess) => render(sess));
client.auth.getSession().then(({ data }) => render(data.session));
