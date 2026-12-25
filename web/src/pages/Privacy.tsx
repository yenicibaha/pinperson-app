import { useState } from 'react';
import { Topbar } from '../components/Topbar';
import { api } from '../lib/api';
import { useT } from '../lib/i18n';
import { clearAll, ensureIdentity } from '../lib/prefs';

// Set these at build time; the page must name who is responsible for the data.
const OPERATOR = (import.meta.env.VITE_OPERATOR_NAME as string | undefined) || '';
const CONTACT = (import.meta.env.VITE_CONTACT_EMAIL as string | undefined) || '';

const TEXT = {
  tr: {
    title: 'Gizlilik ve veriler',
    who: 'Veri sorumlusu',
    sections: [
      ['Hangi verileri tutuyoruz?', 'Üyelik yok; adını, telefonunu veya e-postanı istemeyiz. Sunucuda rastgele üretilmiş bir oyuncu numarası, seçtiğin takma ad, skorların, ELO puanın, düellolardaki tahminlerin ve sana daha önce sorulan ünlülerin listesi tutulur. Takma adın ve skorun sıralamada herkese görünür; gerçek adını yazmak zorunda değilsin.'],
      ['Neden tutuyoruz?', 'Sıralamayı, düelloları ve paylaşılan oyun linklerini çalıştırmak ve hileyi önlemek, bir de aynı kişiyi sana tekrar sormamak için. Düello tahminlerin, daha sonra başka oyunculara “kayıtlı maç” olarak takma adınla oynatılabilir.'],
      ['Bu cihazda ne saklanıyor?', 'Oyuncu numaran, takma adın, dil ve ses ayarların, serin ve topladığın ülkeler tarayıcının yerel deposunda durur. Kendi takip çerezimiz yok. Bir paylaşımımızdaki linkten gelirsen yalnızca o linkin günlük toplam ziyaret sayısı bir artar; kimin geldiğini kaydetmeyiz.'],
      ['Ne kadar süre?', 'Skorlar sen silene kadar, oyun linkleri 30 gün tutulur. Fotoğraf kaldırma talebindeki e-posta adresin yalnızca talebi yanıtlamak için kullanılır.'],
      ['Üçüncü taraflar', 'Harita OpenStreetMap verisiyle hazırlandı ve kendi sunucumuzdan gelir; harita için başka bir şirkete bağlanmazsın. Yazı tipleri Google Fonts’tan yüklenir, bu sırada Google IP adresini görür. Oyunu CrazyGames, Poki veya Yandex Games içinde açarsan reklamlar o platformun kurallarına bağlıdır. IP adresin aşırı istekleri sınırlamak için kısa süre bellekte tutulur.'],
      ['Haklarının kullanımı', 'KVKK 11. madde ve GDPR kapsamında verine erişebilir, düzeltilmesini veya silinmesini isteyebilirsin. Silme işlemini aşağıdan kendin yapabilirsin.'],
      ['Fotoğraflar', 'Fotoğraflar Wikimedia Commons’tan açık lisansla alınır, bilgiler Wikidata’dandır. Oyunun gösterilen kişilerle bir bağı yoktur.'],
      ['YouTube videoları', '“TikTok Viralleri” oyununda videolar, sahiplerinin yüklediği yerden YouTube’un kendi oynatıcısıyla açılır; hiçbirini kopyalamıyoruz. Oyunu başlattığında YouTube (Google) IP adresini görür ve kendi kurallarına göre çerez kullanabilir. Oyunu açmazsan YouTube’a bağlanılmaz.'],
      ['Ses kayıtları', '“Hangi Dil?” oyunundaki sesler Google’ın FLEURS veri setinden (Conneau ve ark., 2022) CC BY 4.0 lisansıyla alındı, kısaltıldı ve sıkıştırıldı. Konuşanlar hakkında hiçbir bilgi tutmuyor ve göstermiyoruz; mikrofonunu da hiç kullanmıyoruz.'],
    ],
  },
  en: {
    title: 'Privacy and data',
    who: 'Data controller',
    sections: [
      ['What we store', 'There are no accounts; we never ask for your name, phone or e-mail. The server keeps a randomly generated player number, the nickname you choose, your scores, your ELO, your duel guesses and the list of celebrities you were already asked about. Your nickname and score are public on the leaderboard, so you do not need to use your real name.'],
      ['Why we store it', 'To run leaderboards, duels and shared game links, to prevent cheating, and to avoid asking you about the same person twice. Your duel guesses may later be replayed to other players as a “recorded match” under your nickname.'],
      ['What stays on this device', 'Your player number, nickname, language and sound settings, streak and collected countries are kept in your browser’s local storage. We set no tracking cookies of our own. If you arrive from a link in one of our posts, only that link’s daily total goes up by one; we do not record who came.'],
      ['For how long', 'Scores are kept until you delete them, game links for 30 days. The e-mail address in a photo removal request is only used to answer that request.'],
      ['Third parties', 'The map is made from OpenStreetMap data and comes from our own server, so no other company is contacted for it. Fonts load from Google Fonts, which lets Google see your IP address. Inside CrazyGames, Poki or Yandex Games, ads follow that platform’s rules. Your IP address is briefly kept in memory to limit excessive requests.'],
      ['Your rights', 'Under GDPR and the Turkish KVKK (article 11) you can access, correct or erase your data. You can erase it yourself below.'],
      ['Photos', 'Photos come from Wikimedia Commons under open licences, facts from Wikidata. The game is not affiliated with the people shown.'],
      ['YouTube videos', 'In “TikTok Virals” the videos play in YouTube’s own player from their owners’ uploads; we copy none of them. When you start the game, YouTube (Google) sees your IP address and may use cookies under its own rules. If you never open it, YouTube is not contacted.'],
      ['Voice recordings', 'The voices in “Which Language?” come from Google’s FLEURS dataset (Conneau et al., 2022) under CC BY 4.0; they were shortened and compressed. We keep and show nothing about the speakers, and we never use your microphone.'],
    ],
  },
} as const;

export function Privacy() {
  const { lang, s } = useT();
  const t = TEXT[lang];
  const [ask, setAsk] = useState(false);
  const [msg, setMsg] = useState('');
  const [form, setForm] = useState({ name: '', email: '', reason: '' });
  const [formMsg, setFormMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const remove = async () => {
    setBusy(true);
    try {
      const id = await ensureIdentity();
      if (!id.playerToken) throw new Error(s.netError);
      await api.deleteMe(id);
      clearAll();
      setAsk(false);
      setMsg(s.deleteDone);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.takedown(form.name, form.email, form.reason);
      setForm({ name: '', email: '', reason: '' });
      setFormMsg(s.removalSent);
    } catch (err) {
      setFormMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const field = (k: keyof typeof form) => ({
    value: form[k],
    required: true,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value }),
  });

  return (
    <div className="shell">
      <Topbar />
      <main className="page prose fade-in">
        <h1 className="display">{t.title}</h1>
        {(OPERATOR || CONTACT) && (
          <p>{t.who}: <b>{OPERATOR}</b> {CONTACT && <a href={`mailto:${CONTACT}`}>{CONTACT}</a>}</p>
        )}
        {t.sections.map(([h, p]) => <section key={h}><h2>{h}</h2><p>{p}</p></section>)}

        <section className="panel">
          <h2>{s.deleteTitle}</h2>
          <p>{s.deleteDesc}</p>
          {msg && <p role="status"><b>{msg}</b></p>}
          {ask ? (
            <div className="chips">
              <button className="btn red small" disabled={busy} onClick={() => void remove()}>{s.deleteConfirm}</button>
              <button className="btn ghost small" onClick={() => setAsk(false)}>{s.cancel}</button>
            </div>
          ) : <button className="btn ghost small" onClick={() => { setMsg(''); setAsk(true); }}>{s.deleteBtn}</button>}
        </section>

        <form className="panel" onSubmit={(e) => void send(e)}>
          <h2>{s.removalTitle}</h2>
          <p>{s.removalDesc}</p>
          <label>{s.removalName}<input {...field('name')} minLength={2} maxLength={100} /></label>
          <label>{s.removalEmail}<input {...field('email')} type="email" maxLength={150} /></label>
          <label>{s.removalReason}<textarea {...field('reason')} minLength={5} maxLength={1000} rows={4} /></label>
          {formMsg && <p role="status"><b>{formMsg}</b></p>}
          <button className="btn small" disabled={busy}>{s.removalSend}</button>
        </form>
      </main>
    </div>
  );
}
