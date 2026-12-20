// Homeyo Web W0: sign-in + addon list read against the live homeyo Supabase project.
// The anon key is a public client key, shipped in the app by design. RLS limits rows to the owner.
const SUPABASE_URL = "https://ublxhppdzyxqdzuwqpke.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVibHhocHBkenl4cWR6dXdxcGtlIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzNzY5NDUsImV4cCI6MjExMTk1Mjk0NX0.b_bSg-f-I_800QUChdKCdIknY1mGaoIbVlYp2EIAJVk";

const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const authView = document.getElementById("auth-view");
const appView = document.getElementById("app-view");
const accountArea = document.getElementById("account-area");
const accountEmail = document.getElementById("account-email");
const authError = document.getElementById("auth-error");
const authStatus = document.getElementById("auth-status");
const addonsStatus = document.getElementById("addons-status");
const addonsList = document.getElementById("addons-list");

function showError(msg){ authError.textContent = msg || ""; authError.hidden = !msg; }

async function loadAddons(){
  addonsStatus.textContent = "Loading addons…";
  addonsList.innerHTML = "";
  const { data, error } = await client.from("addons").select("*");
  if (error){ addonsStatus.textContent = "Could not load addons: " + error.message; return; }
  if (!data || data.length === 0){ addonsStatus.textContent = "No addons found for this account yet."; return; }
  addonsStatus.textContent = data.length + (data.length === 1 ? " addon" : " addons");
  for (const row of data){
    const li = document.createElement("li");
    const name = row.name || row.title || row.manifest_url || row.url || row.manifestUrl || "Addon";
    const url = row.manifest_url || row.url || row.manifestUrl || "";
    const nameEl = document.createElement("div"); nameEl.className = "name"; nameEl.textContent = String(name);
    li.appendChild(nameEl);
    if (url && String(url) !== String(name)){
      const urlEl = document.createElement("div"); urlEl.className = "url"; urlEl.textContent = String(url);
      li.appendChild(urlEl);
    }
    addonsList.appendChild(li);
  }
}

function render(session){
  const signedIn = !!session;
  authView.hidden = signedIn;
  appView.hidden = !signedIn;
  accountArea.hidden = !signedIn;
  if (signedIn){
    accountEmail.textContent = session.user.email || "";
    loadAddons();
  }
}

document.getElementById("sign-in-form").addEventListener("submit", async (e) => {
  e.preventDefault(); showError("");
  authStatus.hidden = false; authStatus.textContent = "Signing in…";
  const email = document.getElementById("email").value.trim();
  const password = document.getElementById("password").value;
  const { error } = await client.auth.signInWithPassword({ email, password });
  authStatus.hidden = true;
  if (error) showError(error.message);
});

document.getElementById("sign-out").addEventListener("click", async () => { await client.auth.signOut(); });
document.getElementById("reload-addons").addEventListener("click", loadAddons);

client.auth.onAuthStateChange((_event, session) => render(session));
client.auth.getSession().then(({ data }) => render(data.session));
