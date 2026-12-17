// Numero di video mostrati nei risultati
const NUM_RISULTATI = 4;
const KEY_STORAGE = 'yt_api_key';

// Chiave API di YouTube condivisa: incollala tra gli apici, es. 'AIza...'.
// Una chiave inserita in ⚙️ sul telefono ha la precedenza su questa.
const CHIAVE_PREDEFINITA = 'AIzaSyBw5xRFHaI4rOFhDdMMcF8ZM6WMEksPCR0';

const $ = (id) => document.getElementById(id);
const views = { home: $('home'), player: $('player'), settings: $('settings') };

function show(name) {
  Object.entries(views).forEach(([k, el]) => el.classList.toggle('hidden', k !== name));
}

function getKey() {
  let personale = '';
  try { personale = localStorage.getItem(KEY_STORAGE) || ''; } catch {}
  return personale || CHIAVE_PREDEFINITA;
}

function setStatus(text) { $('status').textContent = text; }

// ---------- Riconoscimento vocale ----------
// Il simbolo dell'infinito ha due lati: rosso = cerca video su YouTube, verde = cerca podcast
const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null;
let fonteVoce = 'youtube';
const pulsanteVoce = () => $(fonteVoce === 'podcast' ? 'btn-mic-sp' : 'btn-mic');
const nomeFonte = (f) => (f === 'podcast' ? 'Podcast' : 'YouTube');

if (SpeechRec) {
  rec = new SpeechRec();
  rec.lang = 'it-IT';
  rec.interimResults = true;
  rec.maxAlternatives = 1;

  rec.onstart = () => { pulsanteVoce().classList.add('listening'); setStatus(`Ti ascolto… (${nomeFonte(fonteVoce)})`); };
  rec.onend = () => document.querySelectorAll('.anello').forEach((b) => b.classList.remove('listening'));
  rec.onerror = (e) => {
    rec.onend();
    if (e.error === 'not-allowed') setStatus('Permesso microfono negato. Abilitalo nelle impostazioni del browser.');
    else if (e.error === 'no-speech') setStatus('Non ho sentito nulla, riprova.');
    else setStatus('Errore microfono: ' + e.error);
  };
  rec.onresult = (e) => {
    const res = e.results[e.results.length - 1];
    const testo = res[0].transcript;
    setStatus('«' + testo + '»');
    if (res.isFinal) cerca(testo, fonteVoce);
  };
} else {
  setStatus('Riconoscimento vocale non supportato: usa Chrome. Puoi scrivere la ricerca qui sotto.');
}

for (const [id, fonte] of [['btn-mic', 'youtube'], ['btn-mic-sp', 'podcast']]) {
  $(id).addEventListener('click', () => {
    if (!rec) return;
    if (fonte === 'youtube' && !getKey()) { show('settings'); return; }
    fonteVoce = fonte;
    try { rec.start(); } catch { /* già in ascolto */ }
  });
}

// Due pulsanti di invio: "YouTube" e "Podcast"
$('text-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = $('text-query').value.trim();
  if (q) cerca(q, e.submitter?.value === 'podcast' ? 'podcast' : 'youtube');
});

// ---------- Conteggio della quota YouTube (solo le richieste di questo telefono) ----------
// YouTube dà 10.000 unità al giorno: una ricerca costa 100, le altre richieste 1.
// La quota si azzera a mezzanotte ora del Pacifico (le 9 del mattino in Italia).
const QUOTA_GIORNO = 10000;
const COSTO_RICERCA = 100;
const giornoPacifico = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });

function leggiQuota() {
  const oggi = { giorno: giornoPacifico(), unita: 0 };
  try {
    const q = JSON.parse(localStorage.getItem('quota_youtube') || 'null');
    return q && q.giorno === oggi.giorno ? q : oggi;
  } catch { return oggi; }
}

function contaQuota(unita) {
  const q = leggiQuota();
  q.unita += unita;
  try { localStorage.setItem('quota_youtube', JSON.stringify(q)); } catch {}
  aggiornaQuota();
}

function aggiornaQuota() {
  const u = leggiQuota().unita;
  const fmt = (n) => n.toLocaleString('it-IT');
  const ricerche = Math.round(u / COSTO_RICERCA);
  const testoQuota = `YouTube oggi, da questo telefono: ${fmt(u)} unità su ${fmt(QUOTA_GIORNO)} `
    + `(come ${fmt(ricerche)} ${ricerche === 1 ? 'ricerca' : 'ricerche'} su ${fmt(QUOTA_GIORNO / COSTO_RICERCA)})`;
  document.querySelectorAll('.quota').forEach((el) => {
    el.textContent = testoQuota;
    el.classList.toggle('quota-alta', u >= QUOTA_GIORNO * 0.8);
  });
}

// Messaggio d'errore di YouTube, con un testo chiaro quando la quota del giorno è finita
function erroreYouTube(data, status) {
  const motivo = data?.error?.errors?.[0]?.reason;
  if (motivo === 'quotaExceeded' || motivo === 'dailyLimitExceeded') {
    return 'Limite giornaliero di YouTube raggiunto: riprova dopo le 9 del mattino.';
  }
  return data?.error?.message || String(status);
}

// ---------- Elenco di video (usato da Cerca e da Novità) ----------
// L'API restituisce entità HTML (es. &#39;): le decodifico senza eseguire HTML
function testo(s) {
  return new DOMParser().parseFromString(s || '', 'text/html').body.textContent;
}

function formatData(iso) {
  return new Date(iso).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
}

// items: [{ id, title, channel, thumb, date?, isNew?, nota?, fonte? }] (nota: testo in più sotto il titolo)
// fonte: 'podcast' per gli episodi di podcast (bordo verde), altrimenti YouTube (bordo rosso)
// opzioni.onRimuovi(video): se presente, ogni video ha una ✕ per toglierlo dall'elenco
// opzioni.tutti: l'elenco completo (tutte le pagine), per passare al video dopo con il dito
let elencoPlayer = [];
function mostraVideo(ul, items, opzioni = {}) {
  ul.innerHTML = '';
  for (const v of items) {
    const li = document.createElement('li');
    li.className = v.fonte === 'podcast' ? 'fonte-pod' : 'fonte-yt';
    const img = document.createElement('img');
    img.src = v.thumb || '';
    img.alt = '';
    const meta = document.createElement('div');
    meta.className = 'meta';
    if (v.isNew) {
      const b = document.createElement('span');
      b.className = 'badge';
      b.textContent = 'NUOVO';
      meta.append(b);
    }
    const t = document.createElement('p');
    t.className = 'title';
    t.textContent = v.title;
    const c = document.createElement('p');
    c.className = 'channel';
    c.textContent = (v.fonte === 'podcast' ? '🎧 ' : '') + v.channel
      + (v.date ? ' · ' + formatData(v.date) : '') + (v.nota ? ' · ' + v.nota : '');
    meta.append(t, c);
    li.append(img, meta);
    if (opzioni.onRimuovi) {
      const x = document.createElement('button');
      x.type = 'button';
      x.className = 'rimuovi';
      x.textContent = '✕';
      x.setAttribute('aria-label', 'Rimuovi ' + v.title);
      x.addEventListener('click', (e) => {
        e.stopPropagation(); // non aprire il video
        opzioni.onRimuovi(v);
      });
      li.append(x);
    }
    li.addEventListener('click', () => { elencoPlayer = opzioni.tutti || items; apriVideo(v.id, v.title, v); });
    ul.append(li);
  }
}

// Barra "◀ Precedenti · pagina · Altri 4 ▶"
function aggiornaPager(el, etichetta, puoiPrima, puoiDopo, visibile) {
  el.classList.toggle('hidden', !visibile);
  el.querySelector('.prev').disabled = !puoiPrima;
  el.querySelector('.next').disabled = !puoiDopo;
  el.querySelector('.num').textContent = etichetta;
}

// ---------- Ricerca (YouTube o Podcast) ----------
// token[i] = come chiedere la pagina i (la prima non ne ha bisogno); undefined = non ci sono altre pagine
const ricerca = { query: '', fonte: 'youtube', pagine: [], token: [], idx: 0 };

// ---------- Ricerche recenti (le ultime 6, un tocco per rifarle) ----------
const MAX_RECENTI = 6;
function leggiRecenti() {
  try { return JSON.parse(localStorage.getItem('ricerche_recenti') || '[]'); } catch { return []; }
}

function aggiungiRecente(q, fonte) {
  const lista = [{ q, fonte }, ...leggiRecenti().filter((r) => !(r.fonte === fonte && r.q.toLowerCase() === q.toLowerCase()))];
  try { localStorage.setItem('ricerche_recenti', JSON.stringify(lista.slice(0, MAX_RECENTI))); } catch {}
  mostraRecenti();
}

function mostraRecenti() {
  const lista = leggiRecenti();
  $('recenti').classList.toggle('hidden', lista.length === 0);
  const box = $('recenti-lista');
  box.innerHTML = '';
  for (const r of lista) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip ' + (r.fonte === 'podcast' ? 'rec-pod' : 'rec-yt');
    b.textContent = (r.fonte === 'podcast' ? '🎧 ' : '▶ ') + r.q;
    b.addEventListener('click', () => { $('text-query').value = r.q; cerca(r.q, r.fonte); });
    box.append(b);
  }
}

$('btn-recenti-cancella').addEventListener('click', () => {
  try { localStorage.removeItem('ricerche_recenti'); } catch {}
  mostraRecenti();
});

async function cerca(query, fonte = 'youtube', escludi = null) {
  if (fonte === 'youtube' && !getKey()) { show('settings'); return; }
  aggiungiRecente(query, fonte);
  // escludi: id del video da non riproporre (la ricerca "Video simili" parte da quello)
  Object.assign(ricerca, { query, fonte, escludi, pagine: [], token: [undefined], idx: 0, tuttiPodcast: null });
  $('results').innerHTML = '';
  $('pager-cerca').classList.add('hidden');
  setStatus(`Cerco «${query}» su ${nomeFonte(fonte)}…`);
  if (await caricaPaginaRicerca(0)) mostraPaginaRicerca();
}

// Podcast: caricaPaginaPodcast è in podcast.js
async function caricaPaginaRicerca(i) {
  if (ricerca.fonte === 'podcast') return caricaPaginaPodcast(i);
  const url = new URL('https://www.googleapis.com/youtube/v3/search');
  url.search = new URLSearchParams({
    part: 'snippet',
    type: 'video',
    videoEmbeddable: 'true',
    maxResults: String(NUM_RISULTATI),
    q: ricerca.query,
    relevanceLanguage: 'it',
    key: getKey(),
    ...(ricerca.token[i] && { pageToken: ricerca.token[i] }),
  });

  try {
    contaQuota(COSTO_RICERCA);
    const r = await fetch(url);
    const data = await r.json();
    if (!r.ok) throw new Error(erroreYouTube(data, r.status));
    ricerca.pagine[i] = (data.items || []).map((it) => ({
      id: it.id.videoId,
      title: testo(it.snippet.title),
      channel: testo(it.snippet.channelTitle),
      thumb: it.snippet.thumbnails?.medium?.url || it.snippet.thumbnails?.default?.url,
    })).filter((v) => v.id !== ricerca.escludi);
    ricerca.token[i + 1] = data.nextPageToken;
    return true;
  } catch (err) {
    setStatus('Errore nella ricerca: ' + err.message);
    return false;
  }
}

function mostraPaginaRicerca() {
  const items = ricerca.pagine[ricerca.idx];
  mostraVideo($('results'), items, { tutti: ricerca.pagine.flat() });
  const cosa = ricerca.fonte === 'podcast' ? 'Episodi di podcast' : 'Video su YouTube';
  setStatus(items.length ? `${cosa} per «${ricerca.query}»`
    : (ricerca.fonte === 'podcast' ? 'Nessun episodio trovato.' : 'Nessun video trovato.'));
  const altre = ricerca.idx + 1 < ricerca.pagine.length || !!ricerca.token[ricerca.idx + 1];
  aggiornaPager($('pager-cerca'), 'Pagina ' + (ricerca.idx + 1), ricerca.idx > 0, altre, items.length > 0);
}

$('pager-cerca').querySelector('.next').addEventListener('click', async (e) => {
  const i = ricerca.idx + 1;
  if (!ricerca.pagine[i]) {
    e.currentTarget.disabled = true;
    setStatus('Carico altri video…');
    if (!(await caricaPaginaRicerca(i))) { e.currentTarget.disabled = false; return; }
  }
  ricerca.idx = i;
  mostraPaginaRicerca();
});

$('pager-cerca').querySelector('.prev').addEventListener('click', () => {
  if (ricerca.idx === 0) return;
  ricerca.idx--;
  mostraPaginaRicerca();
});

// ---------- Player ----------
// Video in riproduzione: { id, title, channel?, thumb?, date? } (usato da "Mi piace")
let videoCorrente = null;
let tempoVideo = 0; // secondo attuale del video, comunicato dal player
let statoPlayer = -1; // 1 = in riproduzione, 2 = in pausa (comunicato dal player)

// enablejsapi=1: l'app può parlare con il player (pausa, secondo attuale)
// hl=it / cc_lang_pref=it: menu e sottotitoli del player in italiano
// (YouTube non permette di scegliere la traccia audio nel player incorporato)
// seg: { inizio?, fine? } in secondi → il video parte e si ferma lì (parametri ufficiali start/end)
function urlPlayer(id, seg) {
  return 'https://www.youtube.com/embed/' + id + '?autoplay=1&playsinline=1&rel=0&enablejsapi=1'
    + '&hl=it&cc_lang_pref=it'
    + (seg?.inizio > 0 ? '&start=' + seg.inizio : '')
    + (seg?.fine > 0 ? '&end=' + seg.fine : '')
    + '&origin=' + encodeURIComponent(location.origin);
}

// Comando ufficiale al player di YouTube, es. comandoPlayer('pauseVideo')
function comandoPlayer(func, args = []) {
  $('yt-frame').contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args }), '*');
}

// Il player, se glielo chiedi, comunica il secondo attuale con dei messaggi
$('yt-frame').addEventListener('load', () => {
  $('yt-frame').contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), '*');
});
window.addEventListener('message', (e) => {
  try {
    if (!/(^|\.)youtube\.com$/.test(new URL(e.origin).hostname)) return;
    const d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data;
    if (typeof d?.info?.currentTime === 'number') tempoVideo = d.info.currentTime;
    if (typeof d?.info?.playerState === 'number') statoPlayer = d.info.playerState;
  } catch { /* messaggio non nostro */ }
});

// ---------- Segmento: inizio e fine segnati, usati quando apri il video da "Mi piace" ----------
// Salvati per video: { idVideo: { inizio?, fine? } } in secondi
function leggiSegmenti() {
  try { return JSON.parse(localStorage.getItem('segmenti_video') || '{}'); } catch { return {}; }
}

function scriviSegmento(id, seg) {
  const s = leggiSegmenti();
  if (seg && (seg.inizio != null || seg.fine != null)) s[id] = seg;
  else delete s[id];
  try { localStorage.setItem('segmenti_video', JSON.stringify(s)); } catch {}
}

// 75 → "1:15", 3725 → "1:02:05"
function formatTempo(sec) {
  sec = Math.floor(sec);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0');
}

function testoSegmento(seg) {
  return `${formatTempo(seg.inizio || 0)} → ${seg.fine != null ? formatTempo(seg.fine) : 'fine'}`;
}

function aggiornaSegmento(messaggio) {
  const seg = videoCorrente && leggiSegmenti()[videoCorrente.id];
  $('segmento-info').textContent = messaggio || (seg ? 'Segmento: ' + testoSegmento(seg) : 'Nessun segmento segnato');
  $('btn-seg-azzera').disabled = !seg;
}

// Secondo attuale: dal lettore audio per i podcast, dai messaggi del player per YouTube
const tempoAttuale = () => (videoCorrente?.fonte === 'podcast' ? $('audio-player').currentTime : tempoVideo);

$('btn-seg-inizio').addEventListener('click', () => {
  if (!videoCorrente) return;
  const seg = { ...leggiSegmenti()[videoCorrente.id], inizio: Math.floor(tempoAttuale()) };
  if (seg.fine != null && seg.fine <= seg.inizio) delete seg.fine; // la vecchia fine ora sarebbe prima
  scriviSegmento(videoCorrente.id, seg);
  aggiornaSegmento();
});

$('btn-seg-fine').addEventListener('click', () => {
  if (!videoCorrente) return;
  const fine = Math.ceil(tempoAttuale());
  const seg = { ...leggiSegmenti()[videoCorrente.id] };
  if (seg.inizio != null && fine <= seg.inizio) {
    aggiornaSegmento(`La fine deve venire dopo l'inizio (${formatTempo(seg.inizio)}).`);
    return;
  }
  seg.fine = fine;
  scriviSegmento(videoCorrente.id, seg);
  aggiornaSegmento();
});

$('btn-seg-azzera').addEventListener('click', () => {
  if (!videoCorrente) return;
  scriviSegmento(videoCorrente.id, null);
  aggiornaSegmento();
});

// video.usaSegmento = true quando il video è aperto dalla scheda "Mi piace";
// video.segmento = { inizio, fine } quando arriva da un link condiviso
// sostituisci = true quando si passa a un altro video con il dito (il tasto Indietro torna all'elenco)
function apriVideo(id, titolo, video, sostituisci = false) {
  videoCorrente = video || { id, title: titolo };
  document.dispatchEvent(new CustomEvent('videoaperto'));
  $('player-title').textContent = titolo;
  const seg = video?.segmento || (video?.usaSegmento ? leggiSegmenti()[id] : null);
  // Episodio di un podcast: lettore audio dell'app, senza i pulsanti solo per YouTube
  const podcast = video?.fonte === 'podcast';
  $('player').classList.toggle('player-podcast', podcast);
  if (podcast) {
    $('yt-frame').src = 'about:blank';
    apriPodcast(video, seg);
    aggiornaSegmento(seg ? 'Riproduco il segmento: ' + testoSegmento(seg) : '');
    show('player');
    if (sostituisci) history.replaceState({ v: 'player' }, '');
    else history.pushState({ v: 'player' }, '');
    return;
  }
  fermaAudio();
  tempoVideo = seg?.inizio || 0;
  statoPlayer = -1;
  $('yt-frame').src = urlPlayer(id, seg);
  aggiornaSegmento(seg ? 'Riproduco il segmento: ' + testoSegmento(seg) : '');
  $('open-yt').href = linkAppYouTube(id);
  // il link "intent" va aperto nella stessa finestra, altrimenti resterebbe una scheda vuota
  $('open-yt').target = /Android/i.test(navigator.userAgent) ? '_self' : '_blank';
  impostaFormato(16, 9);
  show('player');
  if (sostituisci) history.replaceState({ v: 'player' }, '');
  else history.pushState({ v: 'player' }, '');
  formatoVideo(id);
}

// ---------- Lettore audio per i podcast ----------
let fineSegmentoAudio = null; // secondo in cui fermarsi (segmento), oppure null

function apriPodcast(v, seg) {
  const audio = $('audio-player');
  $('podcast-cover').src = v.cover || v.thumb || '';
  $('podcast-show').textContent = v.channel || '';
  $('open-sp').href = linkCercaSpotify(v);
  fineSegmentoAudio = seg?.fine ?? null;
  audio.src = v.audio;
  audio.addEventListener('loadedmetadata', () => {
    if (seg?.inizio > 0) audio.currentTime = seg.inizio;
  }, { once: true });
  audio.play().catch(() => { /* il browser vuole un tocco su ▶ */ });
  // Titolo e copertina anche nella barra delle notifiche / schermata di blocco
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: v.title, artist: v.channel || '', artwork: v.cover ? [{ src: v.cover, sizes: '600x600' }] : [],
    });
  }
}

// Arrivato alla fine del segmento, si ferma
$('audio-player').addEventListener('timeupdate', () => {
  const audio = $('audio-player');
  if (fineSegmentoAudio != null && audio.currentTime >= fineSegmentoAudio) {
    audio.pause();
    fineSegmentoAudio = null; // se riparti a mano, va avanti
  }
});

$('audio-player').addEventListener('error', () => {
  if (videoCorrente?.fonte === 'podcast') aggiornaSegmento('Questo episodio non si riesce a riprodurre qui: prova "Cerca in Spotify".');
});

function fermaAudio() {
  const audio = $('audio-player');
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
}

// Riquadro del player con le proporzioni del video: largo quanto lo schermo,
// ma mai più alto dello spazio disponibile (così i video verticali si vedono grandi)
function impostaFormato(w, h) {
  const box = $('frame-wrap');
  box.style.aspectRatio = `${w} / ${h}`;
  box.style.width = `min(100%, calc((100dvh - 140px) * ${w / h}))`;
}

// Chiede a YouTube le proporzioni del video (1 unità di quota)
async function formatoVideo(id) {
  try {
    const url = new URL('https://www.googleapis.com/youtube/v3/videos');
    url.search = new URLSearchParams({ part: 'player', id, maxHeight: '1280', key: getKey() });
    contaQuota(1);
    const d = await (await fetch(url)).json();
    const p = d.items?.[0]?.player;
    const ancoraAperto = $('yt-frame').src.includes(id);
    if (ancoraAperto && p?.embedWidth && p?.embedHeight) impostaFormato(Number(p.embedWidth), Number(p.embedHeight));
  } catch { /* resta 16:9 */ }
}

// ---------- Condividi (WhatsApp e altre app) ----------
// Apre il menu "Condividi" di Android; se non c'è, apre WhatsApp con il messaggio già scritto.
function condividi(titolo, testo) {
  if (navigator.share) {
    navigator.share({ title: titolo, text: testo }).catch(() => { /* annullato dall'utente */ });
  } else {
    window.open('https://wa.me/?text=' + encodeURIComponent(testo), '_blank', 'noopener');
  }
}

// Link al video. Senza segmento: link normale di YouTube.
// Con un segmento: link a QUESTA app con video e segmento nell'indirizzo. Android passa all'app
// YouTube tutti i link youtube.com (che ignorerebbe la fine), ma non questo: si apre la nostra app,
// che fa partire e fermare il video nei punti giusti (vedi apriVideoDaLink).
function linkVideo(v, seg) {
  if (v.fonte === 'podcast') return v.link || v.audio; // pagina dell'episodio su Apple Podcasts
  if (!seg) return 'https://www.youtube.com/watch?v=' + v.id;
  const p = new URLSearchParams({ v: v.id });
  if (seg.inizio > 0) p.set('start', seg.inizio);
  if (seg.fine > 0) p.set('end', seg.fine);
  p.set('titolo', (v.title || '').slice(0, 100));
  return new URL('./', location.href).href + '?' + p;
}

// Testo per un video: titolo, eventuale segmento e link
// (per i podcast il link non può contenere il segmento: i minuti restano scritti nel messaggio)
function testoVideo(v, seg) {
  const parte = seg ? ` (dal minuto ${formatTempo(seg.inizio || 0)}${seg.fine != null ? ' al ' + formatTempo(seg.fine) : ''})` : '';
  return `${v.title}${parte}\n${linkVideo(v, seg)}`;
}

// Apertura da un link condiviso (…/prima-app/?v=ID&start=80&end=226&titolo=…)
function apriVideoDaLink() {
  const p = new URLSearchParams(location.search);
  const id = p.get('v');
  if (!id || !/^[\w-]{6,20}$/.test(id)) return;
  const intero = (k) => (/^\d+$/.test(p.get(k) || '') ? Number(p.get(k)) : undefined);
  const segmento = { inizio: intero('start'), fine: intero('end') };
  const titolo = p.get('titolo') || 'Video condiviso';
  history.replaceState(null, '', location.pathname); // il tasto indietro torna all'app, senza riaprire il video
  apriVideo(id, titolo, { id, title: titolo, segmento });
}

$('btn-condividi').addEventListener('click', () => {
  if (!videoCorrente) return;
  const seg = videoCorrente.segmento || (videoCorrente.usaSegmento ? leggiSegmenti()[videoCorrente.id] : null);
  comandoPlayer('pauseVideo');
  $('audio-player').pause();
  condividi(videoCorrente.title, testoVideo(videoCorrente, seg));
});

// ---------- Guarda sulla TV ----------
// Apre il video nell'app YouTube, dove c'è il tasto ufficiale per trasmettere alla TV.
// Su Android un link "intent" apre sempre l'app (e il sito solo se l'app non c'è).
function linkAppYouTube(id) {
  const web = 'https://www.youtube.com/watch?v=' + id;
  if (!/Android/i.test(navigator.userAgent)) return web;
  return 'intent://www.youtube.com/watch?v=' + id
    + '#Intent;package=com.google.android.youtube;scheme=https;'
    + 'S.browser_fallback_url=' + encodeURIComponent(web) + ';end';
}

$('open-yt').addEventListener('click', () => {
  // Pausa il video nell'app, così non continua a suonare mentre guardi sulla TV
  comandoPlayer('pauseVideo');
});

// ---------- Video successivo / precedente con il dito ----------
// Dito da destra a sinistra = video dopo; da sinistra a destra = video prima.
// Il gesto si fa su una zona trasparente sopra il video; la striscia in basso resta
// libera per i comandi di YouTube. Un tocco semplice mette in pausa o fa ripartire.
function videoVicino(passo) {
  if (!videoCorrente) return;
  const i = elencoPlayer.findIndex((v) => v.id === videoCorrente.id);
  const v = i < 0 ? null : elencoPlayer[i + passo];
  if (!v) {
    avvisoScorri(i < 0 ? 'Nessun elenco da scorrere' : passo > 0 ? 'Era l’ultimo video dell’elenco' : 'È il primo video dell’elenco');
    return;
  }
  apriVideo(v.id, v.title, v, true);
  avvisoScorri((passo > 0 ? '▶ ' : '◀ ') + (i + passo + 1) + ' di ' + elencoPlayer.length);
}

let timerAvviso = null;
function avvisoScorri(testo) {
  const el = $('avviso-scorri');
  el.textContent = testo;
  el.classList.add('visibile');
  clearTimeout(timerAvviso);
  timerAvviso = setTimeout(() => el.classList.remove('visibile'), 1500);
}

function gestoScorri(el, alTocco) {
  let x0 = 0, y0 = 0, t0 = 0;
  el.addEventListener('pointerdown', (e) => { x0 = e.clientX; y0 = e.clientY; t0 = Date.now(); });
  el.addEventListener('pointerup', (e) => {
    const dx = e.clientX - x0, dy = e.clientY - y0;
    if (Math.abs(dx) > 60 && Math.abs(dx) > 1.5 * Math.abs(dy) && Date.now() - t0 < 1000) {
      videoVicino(dx < 0 ? 1 : -1);
    } else if (Math.abs(dx) < 12 && Math.abs(dy) < 12 && alTocco) {
      alTocco();
    }
  });
}

gestoScorri($('zona-scorri'), () => {
  comandoPlayer(statoPlayer === 1 ? 'pauseVideo' : 'playVideo');
  statoPlayer = statoPlayer === 1 ? 2 : 1; // il player poi conferma lo stato vero
});
gestoScorri($('podcast-cover'), null);

function chiudiVideo() {
  $('yt-frame').src = 'about:blank';
  fermaAudio();
  show('home');
  document.dispatchEvent(new CustomEvent('videochiuso'));
}

$('btn-back').addEventListener('click', () => history.back());
window.addEventListener('popstate', () => {
  if (!views.player.classList.contains('hidden')) chiudiVideo();
  else if (!views.settings.classList.contains('hidden')) show('home');
});

// ---------- Impostazioni ----------
$('btn-settings').addEventListener('click', () => {
  let personale = '';
  try { personale = localStorage.getItem(KEY_STORAGE) || ''; } catch {}
  $('api-key').value = personale;
  show('settings');
});
$('btn-settings-back').addEventListener('click', () => show('home'));
$('btn-save-key').addEventListener('click', () => {
  try { localStorage.setItem(KEY_STORAGE, $('api-key').value.trim()); } catch {}
  show('home');
  setStatus(getKey() ? 'Chiave salvata. Tocca il microfono e parla' : 'Inserisci la chiave API nelle impostazioni ⚙️');
});

// ---------- Copia di sicurezza (Esporta / Importa) ----------
// Solo i dati dell'utente: niente chiavi (YouTube, Claude), niente accesso Google, niente contatore del giorno.
const DATI_BACKUP = [
  'feed_liste', 'feed_lista_attiva', 'feed_canali', 'feed_giorni', 'feed_visti',
  'nov_parole', 'nov_giorni', 'nov_visti',
  'salvati_video', 'salvati_nomi', 'segmenti_video', 'ricerche_recenti', 'modello_claude',
];
const infoBackup = (t) => { $('backup-info').textContent = t; };

function riepilogoBackup(dati) {
  const json = (k, def) => { try { return JSON.parse(dati[k]) ?? def; } catch { return def; } };
  const liste = json('feed_liste', []).length;
  const video = Object.values(json('salvati_video', {})).reduce((n, l) => n + (l?.length || 0), 0);
  return `${liste} ${liste === 1 ? 'lista' : 'liste'} del Feed, ${video} video in Mi piace`;
}

$('btn-esporta').addEventListener('click', async () => {
  const dati = {};
  for (const k of DATI_BACKUP) {
    const v = localStorage.getItem(k);
    if (v !== null) dati[k] = v;
  }
  const oggi = new Date().toISOString().slice(0, 10);
  const testo = JSON.stringify({ app: 'cerca-e-guarda', versione: 1, creato: new Date().toISOString(), dati }, null, 1);
  const nome = `cerca-e-guarda-backup-${oggi}.json`;
  const file = new File([testo], nome, { type: 'application/json' });
  // Sul telefono si apre "Condividi": Drive, WhatsApp, email… Altrimenti si scarica il file.
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Copia di sicurezza Cerca e Guarda' });
      infoBackup(`Copia creata (${riepilogoBackup(dati)}).`);
      return;
    } catch (err) {
      if (err.name === 'AbortError') return; // condivisione annullata
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = nome;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  infoBackup(`File "${nome}" scaricato (${riepilogoBackup(dati)}). Lo trovi nei Download.`);
});

$('btn-importa').addEventListener('click', () => $('file-importa').click());
$('file-importa').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  e.target.value = ''; // così si può riscegliere lo stesso file
  if (!file) return;
  let copia;
  try { copia = JSON.parse(await file.text()); } catch { copia = null; }
  if (copia?.app !== 'cerca-e-guarda' || typeof copia.dati !== 'object' || !copia.dati) {
    infoBackup('Questo file non è una copia di sicurezza di Cerca e Guarda.');
    return;
  }
  const quando = copia.creato ? new Date(copia.creato).toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  if (!confirm(`Ripristinare la copia${quando ? ' del ' + quando : ''} (${riepilogoBackup(copia.dati)})?

`
    + 'Le liste e i video salvati ora su questo telefono verranno sostituiti da quelli del file.')) return;
  for (const k of DATI_BACKUP) {
    const v = copia.dati[k];
    try { typeof v === 'string' ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch {}
  }
  alert("Dati ripristinati. L'app ora si ricarica.");
  location.reload();
});

if (!getKey()) setStatus('Prima volta? Inserisci la chiave API nelle impostazioni ⚙️');
aggiornaQuota();
mostraRecenti();
// Dopo che tutti gli script sono pronti (anche "Mi piace"), apri l'eventuale video di un link condiviso
document.addEventListener('DOMContentLoaded', apriVideoDaLink);

// ---------- Installabilità (PWA) ----------
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js');
}
