// Homeyo Web W1: addon manifests -> Home catalogs -> details -> streams -> playback.
// Backend: the live homeyo Supabase project. The anon key is a public client
// key, shipped in the app by design; RLS limits every row to its owner.
const SUPABASE_URL = "https://ublxhppdzyxqdzuwqpke.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVibHhocHBkenl4cWR6dXdxcGtlIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzNzY5NDUsImV4cCI6MjExMTk1Mjk0NX0.b_bSg-f-I_800QUChdKCdIknY1mGaoIbVlYp2EIAJVk";

const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const $ = (id) => document.getElementById(id);
const authView = $("auth-view"), appView = $("app-view");
const accountArea = $("account-area"), accountEmail = $("account-email");
const homeStatus = $("home-status"), catalogsEl = $("catalogs");
const addonsList = $("addons-list"), cwEl = $("continue-watching");

let session = null;
let addons = []; // {url, base, query, manifest, manifestError}
let currentMeta = null; // {meta, type, id}
let currentPlay = null; // progress context
let hls = null;
let lastProgressWrite = 0;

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

// A stored addon URL is the manifest URL (…/manifest.json, config may live in
// the path or query). Derive the endpoint base + query suffix from it.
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
  addonsList.innerHTML = ""; catalogsEl.innerHTML = "";
  const { data, error } = await client.from("addons").select("*").order("position", { ascending: true });
  if (error){ homeStatus.textContent = "Could not load addons: " + error.message; return; }
  const rows = (data || []).filter(r => r.enabled !== false);
  addons = rows.map(r => ({ url: r.url, ...parseAddonUrl(r.url), manifest: null, manifestError: "" }));

  for (const a of addons){
    const li = document.createElement("li");
    const nameEl = document.createElement("div"); nameEl.className = "name"; nameEl.textContent = a.url;
    nameEl.dataset.role = "addon-name";
    const urlEl = document.createElement("div"); urlEl.className = "url"; urlEl.textContent = "Loading manifest…";
    urlEl.dataset.role = "addon-status";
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

async function loadContinueWatching(){
  cwEl.innerHTML = "";
  const { data, error } = await client.from("watch_progress")
    .select("*").order("last_watched", { ascending: false }).limit(20);
  if (error || !data || !data.length) return;
  const h = document.createElement("h2"); h.textContent = "Continue Watching";
  const rail = document.createElement("div"); rail.className = "rail";
  for (const row of data) rail.appendChild(posterCard({
    id: row.content_id, type: row.content_type, name: row.name, poster: row.poster,
    year: row.duration_ms ? fmtTime(row.position_ms) + " / " + fmtTime(row.duration_ms) : ""
  }));
  cwEl.appendChild(h); cwEl.appendChild(rail);
}

function fmtTime(ms){
  if (!ms) return "";
  const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
  return h ? h + ":" + String(m).padStart(2, "0") + ":" + String(ss).padStart(2, "0")
           : m + ":" + String(ss).padStart(2, "0");
}

function posterCard(meta){
  const b = document.createElement("button");
  b.className = "poster-card"; b.type = "button";
  const img = document.createElement("img");
  img.loading = "lazy"; img.alt = meta.name || ""; img.src = meta.poster || "";
  const t = document.createElement("div"); t.className = "t"; t.textContent = meta.name || "";
  const y = document.createElement("div"); y.className = "y"; y.textContent = meta.year || meta.releaseInfo || "";
  b.appendChild(img); b.appendChild(t); b.appendChild(y);
  b.addEventListener("click", () => openDetail(meta.type, meta.id));
  return b;
}

async function loadCatalogs(){
  catalogsEl.innerHTML = "";
  for (const a of addons){
    if (!a.manifest || !Array.isArray(a.manifest.catalogs)) continue;
    for (const cat of a.manifest.catalogs){
      if (!["movie", "series"].includes(cat.type)) continue;
      const extra = Array.isArray(cat.extra) ? cat.extra : [];
      if (extra.some(e => e.isRequired)) continue; // search-only catalog
      const section = document.createElement("div");
      const h = document.createElement("h2");
      h.textContent = (cat.name || cat.id) + " · " + (a.manifest.name || "");
      const rail = document.createElement("div"); rail.className = "rail";
      rail.innerHTML = '<span class="muted">Loading…</span>';
      section.appendChild(h); section.appendChild(rail); catalogsEl.appendChild(section);
      try {
        const data = await fetchJSON(endpoint(a, "catalog/" + cat.type + "/" + encodeURIComponent(cat.id) + ".json"));
        rail.innerHTML = "";
        const metas = (data && data.metas) || [];
        if (!metas.length){ rail.innerHTML = '<span class="muted">No titles returned.</span>'; continue; }
        for (const meta of metas) rail.appendChild(posterCard({ ...meta, type: meta.type || cat.type }));
      } catch (e) {
        rail.innerHTML = "";
        const s = document.createElement("span"); s.className = "muted";
        s.textContent = "This catalog could not be loaded in the browser (" + (e.message || "blocked") + ").";
        rail.appendChild(s);
      }
    }
  }
}

function showView(name){
  $("home-view").hidden = name !== "home";
  $("detail-view").hidden = name !== "detail";
  $("streams-view").hidden = name !== "streams";
}

async function openDetail(type, id){
  showView("detail");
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
  const img = document.createElement("img"); img.src = meta.poster || ""; img.alt = meta.name || "";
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
      const sh = document.createElement("h2"); sh.textContent = "Season " + season; body.appendChild(sh);
      const list = document.createElement("div"); list.className = "episodes";
      for (const v of meta.videos.filter(v => (v.season || 1) === season)){
        const b = document.createElement("button");
        b.className = "stream-item"; b.type = "button";
        const n = document.createElement("div"); n.className = "name";
        n.textContent = (v.episode ? "E" + v.episode + " · " : "") + (v.title || v.name || "");
        const d = document.createElement("div"); d.className = "title"; d.textContent = v.overview || "";
        b.appendChild(n); if (v.overview) b.appendChild(d);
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
        const t = document.createElement("div"); t.className = "title"; t.textContent = s.title || s.description || "";
        b.appendChild(n); if (s.title || s.description) b.appendChild(t);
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

  // Resume point, if we have one for this title.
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
    video.src = s.url; // native HLS (Safari) or MP4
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
$("brand-home").addEventListener("click", () => showView("home"));
$("reload-addons").addEventListener("click", loadAddons);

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
  accountArea.hidden = !signedIn;
  if (signedIn){
    accountEmail.textContent = sess.user.email || ""; showView("home");
    if (loadedForUser !== sess.user.id){ loadedForUser = sess.user.id; loadAddons(); }
  } else { loadedForUser = null; }
}
client.auth.onAuthStateChange((_e, sess) => render(sess));
client.auth.getSession().then(({ data }) => render(data.session));
