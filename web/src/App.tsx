import { Home } from './pages/Home';
import { Play } from './pages/Play';
import { Duel } from './pages/Duel';
import { Leaderboard } from './pages/Leaderboard';
import { Party } from './pages/Party';
import { Passport } from './pages/Passport';
import { Privacy } from './pages/Privacy';
import { Setup } from './pages/Setup';
import { Quiz } from './pages/Quiz';
import { Voice } from './pages/Voice';
import { useRoute } from './lib/router';

export function App() {
  const { path, params } = useRoute();

  if (path.startsWith('/play/')) {
    const mode = path.split('/')[2];
    const code = path.split('/')[3];
    return <Play key={path + params.toString()} mode={mode} code={code} params={params} />;
  }
  // One question per screen unless the link already says which game.
  const ready = path === '/duel' ? ['auto', 'make', 'room'] : ['new', 'room'];
  if (path === '/new' || ((path === '/duel' || path === '/party') && !ready.some((k) => params.get(k)))) {
    const p = new URLSearchParams(params);
    if (path === '/party') p.set('with', 'party');
    return <Setup key={path + params.toString()} params={p} />;
  }
  if (path === '/duel') return <Duel key={params.toString()} params={params} />;
  if (path === '/party') return <Party key={params.toString()} params={params} />;
  if (path === '/quiz/viral') return <Voice key={path} auto="viral" />;
  if (path === '/quiz/tune') return <Voice key={path} auto="tune" />;
  if (path === '/quiz/lang' || path === '/quiz/lang_survival') return <Voice key={path} auto={path === '/quiz/lang' ? 'lang' : 'lang_survival'} />;
  if (path === '/quiz/survival') return <Quiz key={`survival${params}`} mode="survival" category={params.get('cat') || 'all'} />;
  if (path === '/quiz/who') return <Quiz key={`who${params}`} mode="who" category={params.get('cat') || 'all'} />;
  if (path === '/leaderboard') return <Leaderboard key={params.get('tab') ?? ''} params={params} />;
  if (path === '/passport') return <Passport />;
  if (path === '/privacy') return <Privacy />;
  return <Home />;
}
