// Modelos de nota (inspirados nos templates do AFFiNE) e nota do diário.
import { dayKey } from './stats.js';

const WEEKDAYS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

export function longDate(d = new Date()) {
  return `${WEEKDAYS[d.getDay()]}, ${d.getDate()} de ${MONTHS[d.getMonth()]} de ${d.getFullYear()}`;
}

export const TEMPLATES = [
  { id: 'blank', name: 'Nota em branco', title: () => '', tags: [], body: () => '' },
  {
    id: 'daily', name: 'Diário do dia', tags: ['diário'],
    title: (d) => `Diário ${dayKey(d.getTime())}`,
    body: (d) => `## ${longDate(d)}\n\n### Foco do dia\n- [ ] \n\n### Anotações\n\n\n### Gratidão\n- \n`,
  },
  {
    id: 'meeting', name: 'Reunião', tags: ['reunião'],
    title: (d) => `Reunião ${dayKey(d.getTime())}`,
    body: () => '**Participantes:** \n**Objetivo:** \n\n## Pauta\n1. \n\n## Decisões\n- \n\n## Próximos passos\n- [ ] \n',
  },
  {
    id: 'tasks', name: 'Lista de tarefas', tags: ['tarefas'],
    title: () => 'Tarefas',
    body: () => '## Hoje\n- [ ] \n\n## Em breve\n- [ ] \n\n## Concluídas\n- [x] \n',
  },
  {
    id: 'study', name: 'Resumo de estudo', tags: ['estudo'],
    title: () => 'Resumo de estudo',
    body: () => '## Tema\n\n## Pontos principais\n- \n\n## Dúvidas\n- \n\n## Revisão\n| Data | Revisado | Observação |\n| --- | --- | --- |\n|  |  |  |\n',
  },
  {
    id: 'project', name: 'Projeto', tags: ['projeto'],
    title: () => 'Novo projeto',
    body: () => '## Objetivo\n\n## Escopo\n- \n\n## Marcos\n| Marco | Prazo | Status |\n| --- | --- | --- |\n|  |  |  |\n\n## Riscos\n- \n',
  },
];

export function fromTemplate(id, now = new Date()) {
  const t = TEMPLATES.find((x) => x.id === id) || TEMPLATES[0];
  return { title: t.title(now), body: t.body(now), tags: [...t.tags] };
}

export function dailyTitle(now = new Date()) { return `Diário ${dayKey(now.getTime())}`; }
