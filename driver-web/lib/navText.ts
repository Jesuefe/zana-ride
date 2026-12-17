import type { Lang } from './lang';

type Step = { instruction: string; name: string; type: string; modifier: string | null };

const RW: Record<string, string> = {
  depart: 'Tangira',
  'turn:right': 'Hindukira iburyo',
  'turn:left': 'Hindukira ibumoso',
  'turn:slight right': 'Hindukira gato iburyo',
  'turn:slight left': 'Hindukira gato ibumoso',
  'turn:sharp right': 'Hindukira cyane iburyo',
  'turn:sharp left': 'Hindukira cyane ibumoso',
  'turn:uturn': 'Subira inyuma (U-turn)',
  'turn:straight': 'Komeza ugororotse',
  continue: 'Komeza ugororotse',
  merge: 'Komeza uhuze n’undi muhanda',
  roundabout: 'Injira mu ruziga (roundabout)',
  'exit roundabout': 'Sohoka mu ruziga (roundabout)',
  arrive: 'Wageze aho ugiye',
};
const FR: Record<string, string> = {
  depart: 'Démarrez',
  'turn:right': 'Tournez à droite',
  'turn:left': 'Tournez à gauche',
  'turn:slight right': 'Tournez légèrement à droite',
  'turn:slight left': 'Tournez légèrement à gauche',
  'turn:sharp right': 'Tournez franchement à droite',
  'turn:sharp left': 'Tournez franchement à gauche',
  'turn:uturn': 'Faites demi-tour',
  'turn:straight': 'Continuez tout droit',
  continue: 'Continuez tout droit',
  merge: 'Insérez-vous',
  roundabout: 'Entrez dans le rond-point',
  'exit roundabout': 'Sortez du rond-point',
  arrive: 'Vous êtes arrivé',
};

function key(st: Step): string {
  if (st.type === 'turn') return `turn:${st.modifier ?? 'straight'}`;
  return st.type;
}

/** Direction text in the driver's language. English comes straight from the routing engine; other languages are built here. */
export function navText(st: Step, lang: Lang): string {
  if (lang === 'en') {
    return st.name && st.type !== 'arrive' && !st.instruction.toLowerCase().includes(st.name.toLowerCase()) ? `${st.instruction} onto ${st.name}` : st.instruction;
  }
  const base = (lang === 'rw' ? RW : FR)[key(st)] ?? (lang === 'rw' ? 'Komeza ugororotse' : 'Continuez tout droit');
  if (!st.name || st.type === 'arrive' || st.type === 'depart') return st.name && st.type === 'depart' ? `${base} ${lang === 'rw' ? 'kuri' : 'sur'} ${st.name}` : base;
  return lang === 'rw' ? `${base}, ujye kuri ${st.name}` : `${base} sur ${st.name}`;
}
