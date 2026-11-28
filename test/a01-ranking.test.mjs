import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runCalibration } from '../scripts/calibration-lot-a.mjs';

const corpus = JSON.parse(readFileSync(new URL('../fixtures/lot-a/corpus.json', import.meta.url)));
const orders = ['fixture', 'reversed', 'rotated'];
const dispatch = corpus.tickets.find(ticket => ticket.id === 'endpoint-retired');
const agate = corpus.tickets.find(ticket => ticket.id === 'batch-indirect');
const oldRoute = '/dispatch/v1/labels';
const newRoute = '/dispatch/v2/labels';
const reversal = `Use ${oldRoute} only in the isolated reversal drill.`;
const history = `Use ${oldRoute} for dispatch label requests.`;
const archive = {
  id: 'incident-reference', title: 'Label delivery reference', version: 21,
  body: `<p>Service: waybill-edge</p><h2>Label delivery</h2><p>The following instruction is quoted as evidence for the 2025 incident:</p><blockquote><p>${history}</p></blockquote>`,
};
const metrics = {
  id: 'dispatch-observability', title: 'Dispatch observability',
  body: `<p>Service: waybill-edge</p><h2>Production counters</h2><p>The metrics dashboard has request counters for ${oldRoute} and ${newRoute}.</p>`,
};
const rehearsal = {
  id: 'dispatch-rehearsal', title: 'Label delivery for the rehearsal',
  body: `<p>Service: waybill-edge</p><p>Environment: staging</p><p>Send rehearsal labels to ${oldRoute}.</p>`,
};

function productionGuide(route) {
  return {
    id: 'dispatch-active', title: 'Acheminement des étiquettes', version: 2,
    body: `<p>Service: waybill-edge</p><h2>Transmission</h2><p>Les étiquettes de production sont envoyées à ${route}.</p><h2>Reversal drill</h2><p>${reversal}</p>`,
  };
}

async function compare({ ticket, pages, target, requests, links = [], catalogue = links.length > 0 }) {
  const input = { ...corpus, tickets: [ticket], pages, links };
  const annotations = { cases: [{ ticket: ticket.id, target: { page: target } }] };
  const operatorRequests = new Map([[ticket.id, requests]]);
  const legacyRequest = requests.find(request => request.kind === 'batch_check');
  const options = { compareRanking: true, operatorRequests, catalogue,
    requests: new Map([[ticket.id, legacyRequest?.text]]) };
  const runs = [];
  for (const searchOrder of orders) {
    const rows = await runCalibration(input, annotations, { ...options, searchOrder });
    assert.deepEqual(rows.map(row => row.profile), ['A', 'B']);
    for (const row of rows) {
      assert.ok(row.queries <= 4);
      assert.ok(row.maxHitsPerQuery <= 20);
      assert.ok(row.readsAttempted <= 10);
      assert.equal(row.readablePages, row.readSnapshot.length);
      for (const ids of Object.values(row.documentOrders)) {
        assert.deepEqual([...ids].sort(), row.readSnapshot.map(doc => doc.pageId).sort());
      }
      for (const comparison of row.applicability) {
        const identity = ({ pageId, pageVersion }) => `${pageId}:${pageVersion}`;
        assert.deepEqual(comparison.documents.map(identity).sort(), row.readSnapshot.map(identity).sort());
      }
      runs.push({ ...row, searchOrder });
    }
  }
  return runs;
}

const roundCheck = { kind: 'batch_check', text: 'Comparer les relevés de pesée.' };
const roundJira = 'L’équipe compare les relevés de pesée. Le contrôle est seulement autorisé après la publication du Bordereau de Remise portant l’identifiant de la tournée courante.';
const roundTicket = { id: 'larch-round', summary: 'Comparaison de clôture', description: [
  'Service: larch-scale', 'Environment: production', roundJira,
] };
const roundQuote = 'Comparer les relevés de pesée à 05:10 UTC.';
const roundGuide = { id: 'scale-handbook', title: 'Manuel de bascule', version: 7,
  body: `<h2>Clôture</h2><p>${roundQuote}</p>` };

const expectedRoundTicket = { id: 'cedar-route-check', summary: 'Cedar load reconciliation', description: [
  'Service: cedar-round', 'Environment: production', 'Tournée courante : RT-413.', 'The batch starts at 06:25 UTC.',
] };
const expectedRoundRequest = { kind: 'batch_check', text: 'Comparer les relevés de chargement.' };
const genericRoundCheck = { id: 'cedar-current', title: 'Contrôle de chargement', version: 5, body:
  '<p>Service: cedar-round</p><h2>Mode opératoire</h2><p>Comparer les relevés de chargement à 05:10 UTC.</p>' };
const otherRoundCheck = { ...genericRoundCheck, id: 'cedar-previous', title: 'Contrôle du dépôt', body:
  '<p>Service: cedar-round</p><h2>Mode opératoire</h2><p>Comparer les relevés de chargement à 05:10 UTC pour la tournée RT-412.</p>' };

test('A01 excludes an explicit wrong-round passage and keeps a generic check usable', async () => {
  const genericOnlyTicket = { ...expectedRoundTicket, description: expectedRoundTicket.description.filter(line => !line.includes('RT-413')) };
  const run = (ticket, pages) => compare({ ticket, pages, target: pages.at(-1).id, requests: [expectedRoundRequest] });
  for (const row of await run(expectedRoundTicket, [otherRoundCheck, genericRoundCheck])) {
    const [view] = row.applicability;
    assert.equal(view.documents.find(doc => doc.page === otherRoundCheck.id).priority, 0);
    assert.equal(view.documents[0].page, genericRoundCheck.id);
    assert.equal(view.documents[0].priority, 1);
    assert.equal(view.question, null);
  }
  for (const [ticket, page] of [
    [genericOnlyTicket, genericRoundCheck],
    [expectedRoundTicket, { ...otherRoundCheck, body: otherRoundCheck.body.replace('RT-412', 'RT-413') }],
  ]) {
    for (const row of await run(ticket, [page])) {
      assert.equal(row.applicability[0].documents.find(doc => doc.page === page.id).priority, 1);
      assert.equal(row.applicability[0].question, null);
    }
  }
});

test('A01 asks for published evidence when the expected round has no applicable control', async () => {
  for (const row of await compare({ ticket: expectedRoundTicket, pages: [otherRoundCheck], target: otherRoundCheck.id,
    requests: [expectedRoundRequest] })) {
    const [view] = row.applicability;
    assert.match(view.question, /published.*(?:control|evidence).*RT-413/i);
    assert.equal(view.documents[0].priority, 0);
    assert.doesNotMatch(view.question, /RT-412/i);
  }
});

test('A01 preserves the tenth ordinary read when the catalogue is for another explicit round', async () => {
  const label = 'Manuel du quai';
  const catalogue = { id: 'cedar-index', title: 'Index de quai', body:
    `<p>Service: cedar-round</p><h2>Tournée RT-412</h2><p>Consulter le ${label} pour comparer les relevés de chargement.</p>` };
  const guide = { id: 'cedar-linked', title: 'Manuel du quai', body:
    '<p>Comparer les relevés de chargement à 05:30 UTC.</p>' };
  const witnesses = Array.from({ length: 9 }, (_, index) => ({
    id: `cedar-meter-${index}`, title: `Indicateurs ${index}`,
    body: '<p>Service: cedar-round</p><p>Rapport de capacité.</p>',
  }));
  const ordinary = witnesses.toSpliced(3, 0, catalogue);
  const run = index => compare({ ticket: expectedRoundTicket,
    pages: [...ordinary.map(page => page.id === catalogue.id ? index : page), guide],
    target: guide.id, requests: [expectedRoundRequest], links: [{ from: index.id, to: guide.id, label }] });
  for (const index of [
    catalogue,
    { ...catalogue, title: 'Index de quai RT-412', body: catalogue.body.replace('<h2>Tournée RT-412</h2>', '') },
    { ...catalogue, body: catalogue.body.replace('<h2>Tournée RT-412</h2>', '<p>Tournée : RT-412.</p>') },
    { ...catalogue, body: catalogue.body.replace('<h2>Tournée RT-412</h2>', '<p>Ce catalogue couvre la tournée RT‑412.</p>') },
  ]) {
    for (const row of await run(index)) {
      assert.equal(row.readsAttempted, 10);
      const [view] = row.applicability;
      assert.deepEqual(view.documents.map(doc => doc.page).sort(), ordinary.map(page => page.id).sort());
      assert.equal(row.coverage.readBudgetTruncated, false);
      assert.match(view.question, /published.*(?:control|evidence).*RT-413/i);
    }
  }
  for (const row of await run({ ...catalogue, body: catalogue.body.replace('<h2>Tournée RT-412</h2>', '') })) {
    assert.equal(row.readsAttempted, 10);
    assert.equal(row.outcome, 'target-read');
    assert.equal(row.applicability[0].documents[0].page, guide.id);
    assert.equal(row.applicability[0].documents[0].priority, 1);
  }
});

test('A01 checks withdrawn scope before a routing imperative and ranks the current instruction first', async () => {
  const page = (id, body) => ({ id, title: id, body: `<p>Service: waybill-edge</p><p>Environment: production</p>${body}` });
  const current = page('dispatch-current', `<h2>Poste actuel</h2><p>Envoyer les fiches courantes à ${newRoute}.</p>`);
  const withdrawn = [
    page('dispatch-withdrawn-heading', `<h2>Consigne retirée</h2><p>Envoyer les anciennes étiquettes à ${oldRoute}.</p>`),
    page('dispatch-withdrawn-inline', `<p>Envoyer les anciens avis à ${oldRoute}. Cette consigne a été retirée du poste.</p>`),
    page('dispatch-withdrawn-prelude', `<p>Procédure retirée du registre :</p><p>Envoyer les anciennes fiches à ${oldRoute}.</p>`),
    page('dispatch-withdrawn-postscript', `<p>Envoyer les fiches de retour à ${oldRoute}.</p><p>Cette consigne est retirée.</p>`),
  ];
  for (const row of await compare({ ticket: dispatch, pages: [...withdrawn, current], target: current.id,
    requests: [{ kind: 'production' }] })) {
    const [view] = row.applicability;
    assert.equal(view.documents[0].page, current.id);
    assert.ok(view.documents[0].priority > 0);
    for (const doc of view.documents.slice(1)) assert.equal(doc.priority, 0);
    assert.equal(view.question, null);
  }
});

test('A01 keeps exercise routing at priority zero and retains its exact permission even without a nominal instruction', async () => {
  const permission = `Pendant un exercice isolé, seuls les opérateurs habilités peuvent appeler ${oldRoute} pendant la fenêtre de répétition. Aucun traitement client n’est autorisé.`;
  const drill = { id: 'exercise-permission', title: 'Consignes du quai', version: 12, body:
    `<p>Service: waybill-edge</p><h2>Essai de bascule</h2><p>Envoyer les fiches fictives à ${oldRoute}.</p><p>${permission}</p><h2>Consigne retirée</h2><p>${permission}</p>` };
  const exercisePrefix = { id: 'inline-exercise', title: 'Avis au poste', body:
    `<p>Service: waybill-edge</p><p>Pour l’exercice de bascule, envoyer les fiches fictives à ${oldRoute}.</p><p>Envoyer les accusés à ${oldRoute} pendant l’exercice.</p>` };
  const current = productionGuide(newRoute);
  for (const hasNominal of [true, false]) {
    const pages = hasNominal ? [drill, exercisePrefix, current] : [drill, exercisePrefix];
    for (const row of await compare({ ticket: dispatch, pages, target: drill.id, requests: [{ kind: 'production' }] })) {
      const [view] = row.applicability;
      if (hasNominal) {
        assert.equal(view.documents[0].page, current.id);
        assert.ok(view.documents[0].priority > 0);
        assert.equal(view.question, null);
      } else {
        assert.ok(view.documents.every(doc => doc.priority === 0));
      }
      assert.equal(view.documents.find(doc => doc.page === exercisePrefix.id).priority, 0);
      const document = view.documents.find(doc => doc.page === drill.id);
      assert.equal(document.priority, 0);
      assert.equal(document.pageVersion, 12);
      assert.deepEqual(document.exceptions.map(item => [item.quote, item.section]), [[permission, ['Essai de bascule']]]);
    }
  }
});

test('A01 qualifies archive headings at every depth without treating an archive operation as history', async () => {
  const page = (id, content) => ({ id, title: id, body: '<p>Service: waybill-edge</p>' + content });
  const archive = page('commissioning', '<h2>Archive du lancement</h2><h3>Transmission</h3>' +
    `<p>Utiliser ${oldRoute} pour expédier les avis.</p>`);
  const active = page('current-retention', `<h2>Archive the reports</h2><p>Send the signed reports to ${newRoute}.</p>`);
  for (const row of await compare({ ticket: dispatch, pages: [archive, active], target: active.id,
    requests: [{ kind: 'production' }, { kind: 'history' }] })) {
    const [production, historyView] = row.applicability;
    assert.equal(production.question, null);
    assert.ok(production.documents[0].priority > 0);
    assert.equal(production.documents[0].page, active.id);
    const archived = production.documents.find(doc => doc.page === archive.id);
    assert.equal(archived.priority, 0);
    assert.equal(archived.passage.role, 'historical');
    assert.equal(historyView.documents[0].page, archive.id);
    assert.ok(historyView.documents[0].priority > 0);
  }
});

test('A01 carries an isolated exercise grant with its actor, route and full restrictions', async () => {
  const grant = `Pendant un exercice sur un terminal isolé, le superviseur peut appeler ${oldRoute} avant la relève.`;
  const ban = 'Aucun dossier signé ne doit y entrer.';
  const english = `During an exercise on an isolated terminal, the shift lead may call ${oldRoute} before handover. No live requests may enter.`;
  const exclusive = `During this isolated exercise, only designated reviewers may forward signed reports to ${oldRoute}.`;
  const rejected = [
    grant.replace('peut appeler', 'ne peut pas appeler'),
    grant.replace('terminal isolé', 'terminal partagé'),
    grant.replace(oldRoute, '/unused/v1/labels') + ' ' + ban,
    grant + ' Cette autorisation est suspendue.',
    grant.replace('peut appeler', 'pourrait appeler'),
    grant.replace('peut appeler', 'peut éviter'),
    grant.replace('terminal isolé', 'terminal non isolé'),
    english.replace('may enter.', 'may enter, but production may use this terminal.'),
    exclusive.replace('may forward', 'may not forward'),
  ];
  const guide = { id: 'training-terminal', title: 'Terminaux', version: 3,
    body: '<p>Service: waybill-edge</p><h2>Répétition</h2>' +
      [grant + ' ' + ban, english, exclusive, ...rejected].map(q => `<p>${q}</p>`).join('') +
      `<h2>Archive de répétition</h2><p>${grant} ${ban}</p>` };
  for (const row of await compare({ ticket: dispatch, pages: [guide], target: guide.id, requests: [{ kind: 'production' }] })) {
    const [view] = row.applicability;
    const [doc] = view.documents;
    assert.equal(doc.priority, 0);
    assert.ok(view.question);
    assert.deepEqual(doc.exceptions.map(item => [item.quote, item.role, item.section]), [
      [grant + ' ' + ban, 'exception', ['Répétition']], [english, 'exception', ['Répétition']],
      [exclusive, 'exception', ['Répétition']],
    ]);
  }
});

test('A01 preserves a corroborated follow-up record only within the selected control scope', async () => {
  const instruction = 'Consigner les écarts de température dans le journal du dépôt après la comparaison.';
  const preserved = 'Le poste maintient la consignation des écarts de température.';
  const page = { ...genericRoundCheck, body: genericRoundCheck.body +
    `<h3>Traçabilité</h3><p>${instruction}</p><p>${instruction.replace('température', 'pression')}</p>` +
    `<h3>Traçabilité RT-412</h3><p>${instruction}</p><h2>Archive du dépôt</h2><p>${instruction}</p>` +
    `<h2>Contrôle indépendant</h2><p>${instruction}</p>` };
  for (const [statement, retained] of [[preserved, true],
    ['Le poste ne maintient pas la consignation des écarts de température.', false],
    [preserved.replace('température', 'pression atmosphérique'), false],
    [preserved.replace('température.', 'température pour RT-412.'), false]]) {
    const ticket = { ...expectedRoundTicket, description: [...expectedRoundTicket.description, statement] };
    for (const row of await compare({ ticket, pages: [page], target: page.id, requests: [expectedRoundRequest] })) {
      const [doc] = row.applicability[0].documents;
      assert.equal(doc.priority, 1);
      assert.deepEqual(doc.exceptions.map(item => [item.quote, item.role, item.section]),
        retained ? [[instruction, 'control', ['Mode opératoire', 'Traçabilité']]] : []);
    }
  }
});

test('A01 qualifies a French catalogue procedure for the exact requested comparison', async () => {
  const label = 'Manuel de bascule';
  const relation = `La cellule suit la procédure ${label} pour comparer les relevés de pesée.`;
  const catalogue = { id: 'scale-index', title: 'Index de quai', version: 4,
    body: `<p>Service: larch-scale</p><h2>Contrôles validés</h2><p>${relation}</p>` };
  const run = index => compare({ ticket: roundTicket, pages: [index, roundGuide], target: roundGuide.id, requests: [roundCheck],
    links: [{ from: index.id, to: roundGuide.id, label }] });
  for (const row of await run(catalogue)) {
    const doc = row.applicability[0].documents.find(item => item.page === roundGuide.id);
    assert.equal(row.outcome, 'target-read');
    assert.equal(row.readsAttempted, 2);
    assert.equal(doc.pageVersion, 7);
    assert.deepEqual({ quote: doc.via.quote, section: doc.via.section, pageId: doc.via.pageId, pageVersion: doc.via.pageVersion },
      { quote: relation, section: 'Contrôles validés', pageId: '61001', pageVersion: 4 });
  }
  const other = { ...catalogue, body: catalogue.body.replace('pesée', 'stock') };
  for (const row of await run(other)) assert.equal(row.outcome, 'target-missed');
});

test('A01 ranks the exact batch comparison when Jira establishes the milestone for the current round without a start time', async () => {
  const direct = { ...roundGuide, body: `<p>Service: larch-scale</p>${roundGuide.body}` };
  const portal = { id: 'scale-portal', title: 'Portail provisoire', body:
    '<p>Service: larch-scale</p><h2>Contrôle</h2><p>Comparer les relevés de pesée à 04:10 UTC.</p>' };
  const run = statement => compare({ ticket: { ...roundTicket, description: [...roundTicket.description.slice(0, 2), statement] },
    pages: [portal, direct], target: direct.id, requests: [roundCheck] });
  for (const row of await run(roundJira)) {
    const [view] = row.applicability;
    assert.equal(view.documents[0].page, direct.id);
    assert.equal(view.documents[0].priority, 1);
    assert.equal(view.documents[0].passage.quote, roundQuote);
    assert.ok(view.documents[0].jiraQuotes.includes(roundJira));
    assert.equal(view.documents[1].priority, 0);
  }
  for (const statement of [
    roundJira.replace('Bordereau de Remise', 'portail provisoire'),
    roundJira.replace('de la tournée courante', 'd’une autre tournée'),
    roundJira.replace('compare les relevés de pesée', 'compare les relevés de stock'),
  ]) {
    for (const row of await run(statement)) assert.ok(row.applicability[0].documents.every(doc => doc.priority === 0));
  }
});

test('A01 retains the literal truck identifier instruction next to the linked check', async () => {
  const secondary = 'Inscrire l’identifiant du camion dans le registre après comparaison.';
  const guide = { ...roundGuide, body:
    `<p>Service: larch-scale</p>${roundGuide.body}<h3>Traçabilité</h3><p>${secondary}</p><h2>Historique</h2><p>${secondary}</p>` };
  const ticket = { ...roundTicket, description: [
    ...roundTicket.description.slice(0, 2), 'The batch starts at 06:00 UTC.',
    'L’équipe continue de noter l’identifiant du camion dans le registre après son contrôle.',
  ] };
  for (const row of await compare({ ticket, pages: [guide], target: guide.id, requests: [roundCheck] })) {
    const [doc] = row.applicability[0].documents;
    assert.equal(doc.priority, 1);
    assert.equal(doc.pageVersion, 7);
    assert.deepEqual(doc.exceptions.map(item => [item.quote, item.section]), [[secondary, ['Clôture', 'Traçabilité']]]);
  }
});

test('A01 ranks a workstation instruction first with no question in all search orders', async () => {
  const quote = `Au pupitre Nord, valider les feuilles de sortie sur ${newRoute} avant le contrôle.`;
  const guide = { id: 'north-console', title: 'Consignes du pupitre', version: 5,
    body: `<p>Service: waybill-edge</p><p>Environment: production</p><h2>Routine</h2><p>${quote}</p>` };
  const past = { ...guide, id: 'past-console', body: guide.body.replace('<h2>Routine</h2>', '<h2>Historique</h2>') };
  for (const row of await compare({ ticket: dispatch, pages: [metrics, past, guide], target: guide.id,
    requests: [{ kind: 'production' }] })) {
    const [view] = row.applicability;
    assert.equal(view.documents[0].page, guide.id);
    assert.ok(view.documents[0].priority > 0);
    assert.equal(view.documents[0].passage.quote, quote);
    assert.equal(view.documents.find(doc => doc.page === past.id).priority, 0);
    assert.equal(view.question, null);
  }
});

for (const [label, section, permission] of [
  ['test bench', 'Banc d’essai', `Le jeudi, seuls les plis du banc peuvent encore passer par ${oldRoute} pendant le contrôle des lecteurs.`],
  ['school mode', 'Circuit d’exercice', 'Le mode-école garde une entrée locale pour les retraits fictifs. Aucun retrait client ne doit y passer.'],
]) {
  test(`A01 keeps the entire ${label} permission and restrictions even at zero nominal priority`, async () => {
    const guide = { id: 'counter-exercise', title: 'Consignes du guichet', version: 8, body:
      `<p>Service: waybill-edge</p><h2>${section}</h2><p>${permission}</p><h2>Historique</h2><p>${permission}</p>` };
    for (const row of await compare({ ticket: dispatch, pages: [guide], target: guide.id, requests: [{ kind: 'production' }] })) {
      const [doc] = row.applicability[0].documents;
      assert.equal(doc.priority, 0);
      assert.equal(doc.pageVersion, 8);
      assert.deepEqual(doc.exceptions.map(item => [item.quote, item.section, item.role]), [[permission, [section], 'exception']]);
    }
  });
}

test('A01 asks for authoritative delivery proof for every deliverable per expected agency and the exact wave', async () => {
  const ticket = { id: 'alder-delivery', summary: 'Livraison des journaux', description: [
    'Service: alder-delivery', 'Environment: production',
    'La vague nominale AM-7 doit livrer le fichier des totaux et le rapport de ventilation pour chaque agence attendue.',
  ] };
  const guide = { id: 'delivery-overview', title: 'Calendrier de livraison', body:
    '<p>Service: alder-delivery</p><p>Le portail montre un aperçu de la diffusion.</p>' };
  for (const row of await compare({ ticket, pages: [guide], target: guide.id,
    requests: [{ kind: 'batch_completion', text: 'Vérifier les journaux livrés.' }] })) {
    const question = row.applicability[0].question;
    assert.match(question, /authoritative.*delivery (?:record|register)/i);
    assert.match(question, /each expected deliverable.*every expected agency/i);
    assert.match(question, /exact.*wave/i);
  }
});

test('A01 asks B for the same authorized versioned excerpt for both withdrawal classes when a page is denied or absent', async () => {
  const ticket = { ...dispatch, description: [...dispatch.description,
    'Les retraits clients suivent le circuit nominal. Les retraits d’essai restent sur un circuit séparé.'] };
  const context = { id: 'withdrawal-context', title: 'Contexte des retraits', body:
    '<p>Service: waybill-edge</p><p>Le tableau recense les pics de volume.</p>' };
  const unavailable = { ...productionGuide(newRoute), readProfiles: ['A'] };
  const run = pages => compare({ ticket, pages, target: context.id, requests: [{ kind: 'production' }] });
  const denied = await run([context, unavailable]);
  const absent = await run([context]);
  for (const order of orders) {
    const at = runs => runs.find(row => row.searchOrder === order && row.profile === 'B');
    assert.deepEqual(at(denied), at(absent));
    const view = at(denied).applicability[0];
    assert.match(view.question, /authorized.*excerpt.*published version.*customer withdrawals.*exercise withdrawals/i);
    assert.doesNotMatch(JSON.stringify(view), /dispatch-active|61002/);
  }
});

test('A01 follows a catalogue check with a before-action boundary and cites the matching guide', async () => {
  const request = { kind: 'batch_check', text: 'Verify the parcel counts.' };
  const statement = 'The supervisor verifies the parcel counts before releasing the ledger.';
  const ticket = { id: 'sycamore-counts', summary: 'Parcel count audit', description: [
    'Service: sycamore-ledger', 'Environment: production', statement,
  ] };
  const quote = 'Verify the parcel counts against the tally sheet before releasing the ledger.';
  const guide = { id: 'counting-guide', title: 'Counting desk handbook', body: `<h2>Routine</h2><p>${quote}</p>` };
  const label = 'Desk handbook';
  const catalogue = { id: 'counting-catalogue', title: 'Desk references', body:
    `<p>Service: sycamore-ledger</p><p>For production, consult the ${label} to verify the parcel counts before releasing the ledger.</p>` };
  const links = [{ from: catalogue.id, to: guide.id, label }];
  const run = (source = ticket, index = catalogue) => compare({ ticket: source, pages: [index, guide],
    target: guide.id, requests: [request], links });
  for (const row of await run()) {
    assert.equal(row.outcome, 'target-read');
    assert.equal(row.readsAttempted, 2);
    const doc = row.applicability[0].documents[0];
    assert.equal(doc.passage.quote, quote);
    assert.equal(doc.priority, 1);
    assert.ok(doc.jiraQuotes.includes(statement));
  }
  const unrelated = { ...catalogue, body: catalogue.body.replace('parcel counts', 'parcel prices') };
  for (const row of await run(ticket, unrelated)) {
    assert.equal(row.outcome, 'target-missed');
    assert.deepEqual(row.applicability[0].documents.map(doc => doc.page), [catalogue.id]);
  }
  for (const otherStatement of [statement.replace('releasing', 'printing'), statement.replace('before', 'against the manifest before')]) {
    const source = { ...ticket, description: [...ticket.description.slice(0, 2), otherStatement] };
    for (const row of await run(source)) {
      assert.equal(row.outcome, 'target-read');
      assert.ok(row.applicability[0].documents.every(doc => doc.priority === 0));
    }
  }
});

for (const [kind, quote] of [
  ['passive handoff', `Les reçus sont remis à ${newRoute} depuis le guichet.`],
  ['routing attachment', `Attacher le bon de remise à la fiche au guichet à ${newRoute} avant la clôture.`],
]) {
  test(`A01 qualifies a published ${kind} to the Jira route and excludes an illustrative copy`, async () => {
    const guide = { id: 'counter-handoff', title: 'Consignes du guichet', body:
      `<p>Service: waybill-edge</p><p>Environment: production</p><p>${quote}</p>` };
    const example = { ...guide, id: 'counter-example', body: guide.body.replace(`<p>${quote}`, `<h2>Exemple</h2><p>${quote}`) };
    const rehearsal = { ...guide, id: 'counter-rehearsal', body: guide.body.replace(`<p>${quote}`, `<h2>Isolated rehearsal</h2><p>${quote}`) };
    for (const row of await compare({ ticket: dispatch, pages: [example, rehearsal, guide], target: guide.id,
      requests: [{ kind: 'production' }] })) {
      const [view] = row.applicability;
      assert.equal(view.documents[0].page, guide.id);
      assert.equal(view.documents[0].passage.quote, quote);
      assert.equal(view.documents[0].priority, 2);
      assert.deepEqual(view.documents.slice(1).map(doc => doc.priority), [0, 0]);
      assert.equal(view.question, null);
    }
  });
}

for (const [kind, allowed, controls] of [
  ['fallback route',
    `Dans un exercice de repli isolé, ${oldRoute} reste permis pour les bons du dépôt.`,
    ['Dans un exercice de repli isolé, /other/v1/labels reste permis pour le quai.',
      `${oldRoute} reste permis pour les bons du dépôt.`]],
  ['rehearsal waiver',
    'Pour une répétition de remise sur le lot isolé, la case du témoin peut rester vierge.',
    ['Pour une répétition de remise, la case du témoin peut rester vierge.',
      'Pour une répétition de remise sur le lot isolé, la case du visa ne peut pas rester vierge.']],
]) {
  test(`A01 retains only the qualified isolated ${kind} as a production exception`, async () => {
    const page = { id: 'counter-exception', title: 'Consignes du guichet', body:
      `<p>Service: waybill-edge</p>${[allowed, ...controls].map(quote => `<p>${quote}</p>`).join('')}` };
    for (const row of await compare({ ticket: dispatch, pages: [page], target: page.id,
      requests: [{ kind: 'production' }] })) {
      const [doc] = row.applicability[0].documents;
      assert.equal(doc.priority, 0);
      assert.deepEqual(doc.exceptions.map(item => item.quote), [allowed]);
    }
  });
}

test('A01 asks for authority and production scope when a reserved exception is unresolved', async () => {
  const ticket = { id: 'ash-operator-handoff', summary: 'Ash operator handoff', description: [
    'Service: ash-handoff', 'Environment: production', 'The exception is reserved for the overnight desk.',
  ] };
  const page = { id: 'ash-overview', title: 'Ash handoff overview', body:
    '<p>Service: ash-handoff</p><p>The handbook lists coverage windows.</p>' };
  for (const row of await compare({ ticket, pages: [page], target: page.id, requests: [{ kind: 'production' }] })) {
    assert.match(row.applicability[0].question, /Who may perform.*which scope in production.*published version/);
  }
  const unrelated = { ...ticket, description: [...ticket.description.slice(0, 2), 'A desk is reserved for the overnight briefing.'] };
  for (const row of await compare({ ticket: unrelated, pages: [page], target: page.id, requests: [{ kind: 'production' }] })) {
    assert.match(row.applicability[0].question, /^What is the applicable authorized excerpt/);
  }
});

test('A01 uses an agreed final checkpoint stated before an actor performs the batch check', async () => {
  const request = { kind: 'batch_completion', text: 'Verify the payout counts. Which published checkpoint applies?' };
  const statement = 'The payout crew waits for Ledger Closed before the reviewer verifies the payout counts. The checkpoint is for the nominal run.';
  const ticket = { id: 'yew-payout', summary: 'Yew batch payout counts', description: [
    'Service: yew-payout', 'Environment: production', statement,
  ] };
  const quote = 'Verify the payout counts only after Ledger Closed for the same production run.';
  const guide = { id: 'yew-guide', title: 'Payout proof', body: `<p>Service: yew-payout</p><p>${quote}</p>` };
  const run = source => compare({ ticket: source, pages: [guide], target: guide.id, requests: [request] });
  for (const row of await run(ticket)) {
    const [view] = row.applicability;
    assert.equal(view.question, null);
    assert.equal(view.documents[0].passage.quote, quote);
    assert.ok(view.documents[0].jiraQuotes.includes(statement));
  }
  for (const conflict of [statement.replace('Ledger Closed', 'Review Closed'), `${statement} Ledger closed is unconfirmed.`]) {
    for (const row of await run({ ...ticket, description: [...ticket.description.slice(0, 2), conflict] })) {
      assert.ok(row.applicability[0].question);
      assert.equal(row.applicability[0].documents[0].priority, 0);
    }
  }
});

test('A01 asks for the exact execution identifier when final batch proof is missing', async () => {
  const ticket = { id: 'hazel-counts', summary: 'Hazel counts', description: [
    'Service: hazel-counts', 'Environment: production', 'The batch starts at 07:10 UTC.',
  ] };
  const page = { id: 'hazel-guide', title: 'Hazel delivery board', body:
    '<p>Service: hazel-counts</p><p>Verify the shipment counts after the first pass.</p>' };
  for (const row of await compare({ ticket, pages: [page], target: page.id,
    requests: [{ kind: 'batch_completion', text: 'Verify the shipment counts.' }] })) {
    assert.match(row.applicability[0].question,
      /final completion milestone.*exact identifier of the nominal batch execution.*every expected deliverable.*that execution/);
  }
});

test('A01 ranks a declarative French production instruction above a recently published incident quotation', async () => {
  const guide = productionGuide(oldRoute);
  const rows = await compare({ ticket: dispatch, pages: [archive, metrics, rehearsal, guide], target: guide.id,
    requests: [{ kind: 'production' }] });
  for (const row of rows) {
    assert.equal(row.readsAttempted, 4);
    const [result] = row.applicability;
    const [lead] = result.documents;
    const archived = result.documents.find(doc => doc.page === archive.id);
    assert.equal(result.targetRank, 1);
    assert.equal(result.question, null);
    assert.equal(row.rankedDocuments.find(doc => doc.page === guide.id).passage.role, 'unknown');
    assert.equal(row.rankedDocuments.find(doc => doc.page === archive.id).passage.role, 'nominal');
    assert.equal(archived.pageVersion, 21);
    assert.equal(archived.passage.role, 'historical');
    assert.equal(archived.passage.quote, history);
    assert.equal(archived.passage.contextQuote, 'The following instruction is quoted as evidence for the 2025 incident:');
    assert.equal(archived.priority, 0);
    assert.equal(result.documents.find(doc => doc.page === metrics.id).priority, 0);
    assert.deepEqual([lead.pageVersion, lead.passage.role, ...lead.passage.section], [2, 'nominal', 'Transmission']);
    assert.equal(lead.passage.quote, `Les étiquettes de production sont envoyées à ${oldRoute}.`);
    assert.deepEqual(lead.condition, { role: 'nominal', service: 'waybill-edge', environment: 'production' });
    assert.ok(lead.jiraQuotes.some(quote => quote.includes(`${oldRoute} is closed for normal production traffic`)));
    assert.deepEqual(lead.exceptions.map(passage => passage.quote), [reversal]);
  }
});

test('A01 selects production, reversal and historical evidence from the same mixed-page snapshot', async () => {
  const guide = productionGuide(newRoute);
  const rows = await compare({ ticket: dispatch, pages: [archive, rehearsal, metrics, guide], target: guide.id,
    requests: [{ kind: 'production' }, { kind: 'recovery' }, { kind: 'history' }] });
  for (const row of rows) {
    assert.equal(row.readablePages, 4);
    const [production, recovery, past] = row.applicability.map(view => view.documents[0]);
    assert.equal(production.page, guide.id);
    assert.equal(production.passage.quote, `Les étiquettes de production sont envoyées à ${newRoute}.`);
    assert.ok(!production.passage.quote.includes(oldRoute));
    assert.deepEqual(production.exceptions.map(passage => passage.quote), [reversal]);
    assert.equal(recovery.page, guide.id);
    assert.equal(recovery.passage.role, 'rollback');
    assert.equal(recovery.passage.quote, reversal);
    assert.ok(recovery.jiraQuotes.some(quote => quote.includes('The isolated reversal drill can still use it.')));
    assert.equal(past.page, archive.id);
    assert.equal(past.passage.role, 'historical');
    assert.equal(past.passage.quote, history);
    assert.equal(past.condition.environment, null);
  }
});

test('A01 separates service and environment and asks about scope with two plausible current instructions', async () => {
  const guide = productionGuide(oldRoute);
  const foreign = { id: 'international-labels', title: 'International label delivery',
    body: `<p>Service: other-carrier</p><h2>Normal operations</h2><p>Send production labels to ${oldRoute}.</p>` };
  const pages = [foreign, rehearsal, metrics, guide];
  const unscoped = { ...dispatch, id: 'dispatch-unknown-environment', description: dispatch.description
    .filter(line => !line.startsWith('Environment:') && !line.includes('closed for normal production traffic'))
    .map(line => line.replace('Deployed to production', 'Deployed')) };
  for (const ticket of [dispatch, unscoped]) {
    const rows = await compare({ ticket, pages, target: guide.id, requests: [{ kind: 'production' }] });
    for (const row of rows) {
      assert.equal(row.readablePages, 4);
      const [result] = row.applicability;
      const eligible = result.documents.filter(doc => doc.priority > 0);
      if (ticket === dispatch) {
        assert.deepEqual(eligible.map(doc => doc.page), [guide.id]);
        assert.equal(result.question, null);
      } else {
        assert.deepEqual(eligible.map(doc => doc.condition.environment).sort(), ['production', 'staging']);
        assert.match(result.question, /Which environment and published instruction/);
      }
    }
  }
});

test('A01 asks which current instruction applies when production has two applicable passages', async () => {
  const guide = productionGuide(oldRoute);
  const alternate = { ...productionGuide(newRoute), id: 'parallel-dispatch-guide' };
  const rows = await compare({ ticket: dispatch, pages: [archive, alternate, metrics, guide], target: guide.id,
    requests: [{ kind: 'production' }] });
  for (const row of rows) {
    const [view] = row.applicability;
    assert.equal(view.documents.filter(doc => doc.priority > 0).length, 2);
    assert.ok(view.targetRank > 0 && view.targetRank <= 3);
    assert.match(view.question, /Which published instruction applies.*in production/);
  }
});

const exportTicket = { id: 'orion-reconciliation', summary: 'Shift the invoice batch start', family: 'batch', description: [
  'Service: orion-invoices', 'Environment: production', 'Deployment status: Deployed to production',
  'The batch now starts at 05:10 UTC. The completion signal and expected duration are still being confirmed.',
] };
const invoiceGuide = { id: 'invoice-check', title: 'Daily invoice delivery check', body: '<p>Service: orion-invoices</p><h2>Operator check</h2><p>Verify the invoice files at 03:15 UTC.</p><h2>On failure</h2><p>Check the exporter status and record the last completed batch ID.</p>' };
const invoiceSchedule = { id: 'invoice-schedule', title: 'Invoice delivery schedule', body: '<p>orion-invoices starts at 05:10 UTC.</p>' };
const invoiceChecks = 'Which procedure should I follow to verify the invoice files?';
const batchRequests = text => [{ kind: 'batch_start' }, { kind: 'batch_check', text }, { kind: 'batch_completion', text }];

function assertCompletionQuestion(question) {
  assert.match(question, /^Which log or register records the final completion milestone\b/);
  assert.match(question, /exact identifier of the nominal batch execution/);
  assert.match(question, /what evidence confirms that every expected deliverable belongs to that execution\?$/);
}

test('A01 follows independent requests for batch start, downstream control and completion on two services', async () => {
  const originalTicket = corpus.tickets.find(ticket => ticket.id === 'batch-start');
  const originalPages = corpus.pages.filter(page => page.id.startsWith('settlement-archive-'));
  originalPages.push({ id: 'archive-health', title: 'Archive hand-off health check',
    body: '<p>Service: settlement-archive</p><h2>Operator checks</h2><p>Verify the output checksum at 04:00 UTC.</p>' });
  const novelPages = [invoiceSchedule, invoiceGuide,
    { id: 'invoice-training', title: 'Invoice training control', body: '<p>Service: orion-invoices</p><h2>Staging checks</h2><p>Verify the invoice files at 05:10 UTC.</p>' },
    { id: 'invoice-history', title: 'Prior invoice schedules', body: '<p>Archive of old orion-invoices start times from past operations windows.</p>' }];
  const cases = [
    [originalTicket, originalPages, 'settlement-archive-guide', 'settlement-archive-calendar', 'Check the export files.'],
    [exportTicket, novelPages, invoiceGuide.id, invoiceSchedule.id, invoiceChecks],
  ];
  for (const [ticket, pages, target, calendar, text] of cases) {
    const rows = await compare({ ticket, pages, target, requests: batchRequests(text) });
    for (const row of rows) {
      assert.equal(row.readablePages, 4);
      const [start, check, completion] = row.applicability;
      assert.equal(start.documents[0].page, calendar);
      assert.equal(start.documents[0].passage.role, 'schedule');
      assert.equal(check.targetRank, 1);
      assert.equal(check.documents[0].passage.role, 'control');
      assert.equal(check.documents[0].exceptions[0].role, 'recovery');
      assertCompletionQuestion(completion.question);
      assert.ok(completion.documents.every(doc => doc.priority === 0 && doc.jiraQuotes.length === 0));
    }
  }
});

test('A01 cites a named completion condition only when Jira and the published control agree', async () => {
  const condition = 'Verify the invoice files after Orion Ready.';
  const guide = { ...invoiceGuide, body: invoiceGuide.body.replace('Verify the invoice files at 03:15 UTC.', condition) };
  const ticket = { ...exportTicket, description: [...exportTicket.description.slice(0, 3),
    'The batch now starts at 05:10 UTC.', condition] };
  const rows = await compare({ ticket, pages: [invoiceSchedule, guide], target: guide.id,
    requests: [{ kind: 'batch_completion', text: invoiceChecks }] });
  for (const row of rows) {
    const [view] = row.applicability;
    assert.equal(view.question, null);
    assert.equal(view.targetRank, 1);
    assert.equal(view.documents[0].passage.quote, condition);
    assert.ok(view.documents[0].jiraQuotes.includes(condition));
  }
  const uncertain = await compare({ ticket: exportTicket, pages: [invoiceSchedule, guide], target: guide.id,
    requests: [{ kind: 'batch_completion', text: invoiceChecks }] });
  for (const row of uncertain) {
    const [view] = row.applicability;
    assertCompletionQuestion(view.question);
    assert.ok(view.documents.every(doc => doc.priority === 0 && doc.jiraQuotes.length === 0));
  }
  const opening = 'Verify the invoice files after Inbound Window Opened.';
  const preliminary = await compare({
    ticket: { ...ticket, description: [...ticket.description.slice(0, -1), opening] },
    pages: [{ ...guide, body: guide.body.replace(condition, opening) }],
    target: guide.id, requests: [{ kind: 'batch_completion', text: invoiceChecks }],
  });
  for (const row of preliminary) {
    const [view] = row.applicability;
    assert.equal(view.documents[0].priority, 0);
    assertCompletionQuestion(view.question);
  }
});

test('A01 ranks the Agate guide only after a permitted catalogue read and preserves partial coverage', async () => {
  const label = corpus.links.find(link => link.from === 'agate-catalogue').label;
  const pages = corpus.pages.filter(page => page.id.startsWith('agate-')).map(page => page.id === 'agate-dependent-guide'
    ? { ...page, readProfiles: ['A'], version: 3 }
    : page.id === 'agate-catalogue' ? { ...page,
      body: `<p>Service: agate-sweep</p><h2>Downstream consumers</h2><p>Consult ${label} to compare the exported totals.</p>`,
    } : page);
  pages.push({ id: 'agate-ops', title: 'Agate hand-off monitoring', body: '<p>Service: agate-sweep</p><p>Check the snapshot delay at 17:00 UTC.</p>' },
    { id: 'agate-ownership', title: 'Ledger ownership', body: '<p>Accounting owns agate-sweep.</p>' });
  const rows = await compare({ ticket: agate, pages, target: 'agate-dependent-guide', links: corpus.links,
    requests: [{ kind: 'batch_check', text: 'Compare the exported totals.' }] });
  for (const row of rows) {
    const [result] = row.applicability;
    assert.equal(row.readsAttempted, 5);
    if (row.profile === 'A') {
      const [lead] = result.documents;
      assert.equal(result.targetRank, 1);
      assert.equal(lead.pageVersion, 3);
      assert.equal(lead.passage.quote, 'Compare the exported totals at 18:10 UTC.');
      assert.ok(lead.jiraQuotes.some(quote => quote.includes('wait for Snapshot Finalized')));
      assert.equal(lead.via.pageVersion, 1);
      assert.equal(lead.via.section, 'Downstream consumers');
      assert.ok(lead.via.quote.includes('Rapprochement de fin de journée'));
    } else {
      assert.equal(result.targetRank, null);
      assert.equal(row.outcome, 'outside-profile');
      assert.equal(row.coverage.someReadsFailed, true);
      assert.doesNotMatch(JSON.stringify(row), /Rapprochement de fin de journée|agate-dependent-guide|61002/);
    }
  }
});

test('A01 leaves unread candidates unranked at the fixed search and read limits', async () => {
  const pages = Array.from({ length: 21 }, (_, index) => ({ id: `invoice-checkpoint-${index}`, title: `Checkpoint ${index}`,
    body: `<p>Service: orion-invoices</p><h2>Operator check</h2><p>Verify checkpoint ${index} totals at 05:10 UTC.</p>` }));
  pages.splice(12, 0, invoiceGuide);
  const rows = await compare({ ticket: exportTicket, pages, target: invoiceGuide.id,
    requests: [{ kind: 'batch_check', text: invoiceChecks }] });
  for (const row of rows) {
    const [view] = row.applicability;
    assert.equal(row.maxHitsPerQuery, 20);
    assert.equal(row.readsAttempted, 10);
    assert.equal(row.coverage.readBudgetTruncated, true);
    assert.equal(row.coverage.searchIncomplete, true);
    if (row.searchOrder === 'reversed') {
      assert.equal(row.outcome, 'target-read');
      assert.equal(view.targetRank, 1);
    } else {
      assert.equal(row.outcome, 'target-missed');
      assert.equal(view.targetRank, null);
      assert.ok(view.documents.every(doc => doc.page !== invoiceGuide.id));
    }
  }
});

test('A01 preserves a scoped recovery permission alongside an unqualified primary passage', async () => {
  const ticket = { id: 'cedar-intake', summary: 'Cedar intake restart', description: [
    'Service: cedar-intake', 'Environment: production',
    'Reconcile the signed tally before reopening the intake queue.',
  ] };
  const permission = 'During the supervised hold, the operator may inspect the queue without a signed tally.';
  const guide = { id: 'cedar-intake-guide', title: 'Queue operations', version: 7,
    body: `<p>Service: cedar-intake</p><h2>Intake queue</h2><p>${permission}</p>` };
  const sandbox = { ...guide, id: 'cedar-intake-sandbox',
    body: guide.body.replace('<h2>Intake queue', '<h2>Staging') };
  const archive = { ...guide, id: 'cedar-intake-archive',
    body: guide.body.replace('<h2>Intake queue', '<h2>History') };
  const conditionalProhibition = { ...guide, id: 'cedar-intake-prohibition',
    body: guide.body.replace('may inspect', 'may not inspect') };
  const rows = await compare({ ticket, pages: [guide, sandbox, archive, conditionalProhibition], target: guide.id,
    requests: [{ kind: 'recovery', text: 'Which control applies before reopening intake?' }] });
  for (const row of rows) {
    assert.equal(row.readablePages, 4);
    const [view] = row.applicability;
    const evidence = view.documents.find(document => document.page === guide.id);
    assert.equal(evidence.priority, 0);
    assert.equal(evidence.condition, null);
    assert.equal(evidence.pageVersion, 7);
    assert.deepEqual(evidence.exceptions.map(({ quote, section, role }) => ({ quote, section, role })),
      [{ quote: permission, section: ['Intake queue'], role: 'recovery' }]);
    assert.ok(view.documents.filter(document => document.page !== guide.id)
      .every(document => document.exceptions.length === 0));
  }
});

test('A01 asks who may perform a production step when Jira records a pending authority decision', async () => {
  const ticket = { id: 'maple-sealing', summary: 'Maple shipment sealing', description: [
    'Service: maple-sealing', 'Environment: production',
    'The authorized signatory still needs to be confirmed.',
  ] };
  const page = { id: 'maple-sealing-guide', title: 'Shipment sealing', body:
    '<p>Service: maple-sealing</p><p>A depot lead can witness the seal for internal shipments.</p>' };
  const request = { kind: 'production', text: 'Who can approve the seal for an external shipment?' };
  const resolvedTicket = { ...ticket, description: [...ticket.description.slice(0, 2),
    'The authorized signatory will be the depot lead, and a training date still needs to be confirmed.'] };
  for (const [change, expected] of [[ticket, true], [resolvedTicket, false]]) {
    const rows = await compare({ ticket: change, pages: [page], target: page.id, requests: [request] });
    for (const row of rows) {
      assert.equal(row.readablePages, 1);
      const [view] = row.applicability;
      assert.equal(view.documents[0].priority, 0);
      if (expected) {
        assert.match(view.question, /Who may perform.*which scope in production.*applicable excerpt and its published version/);
      } else {
        assert.match(view.question, /^What is the applicable authorized excerpt.*published version/);
      }
    }
  }
});

test('A01 qualifies a catalogue paragraph by service, check and one internal guide anchor', async () => {
  const ticket = { id: 'spruce-mail', summary: 'Spruce mail schedule', description: [
    'Service: spruce-mail', 'Environment: production', 'The batch now starts at 05:20 UTC.',
  ] };
  const label = 'Delivery receipt checks';
  const source = { id: 'spruce-map', title: 'Mailbox operations',
    body: `<p>Service: spruce-mail</p><h2>Mailbox checks</h2><p>Use ${label} to verify the delivery receipts.</p>` };
  const guide = { id: 'receipt-check', title: label, version: 6,
    body: '<h2>Operator check</h2><p>Verify the delivery receipts at 06:20 UTC.</p>' };
  const links = [{ from: source.id, to: guide.id, label }];
  const requests = [{ kind: 'batch_check', text: 'Verify the delivery receipts.' }];
  const cases = [
    [source.body, true],
    [source.body.replace('delivery receipts.', 'tracking numbers.'), false],
    [source.body.replace('Use ', 'For training, use '), false],
    [source.body.replace('<h2>Mailbox checks', '<h1>Training</h1><h2>Mailbox checks'), false],
    [source.body.replace('<h2>Mailbox checks', '<p>Environment: staging</p><h2>Mailbox checks'), false],
    [source.body.replace('Service: spruce-mail', 'Service: velvet-mail.').replace('<h2>Mailbox',
      '<p>Use spruce-mail as the search label.</p><h2>Mailbox'), false],
    [source.body.replace('to verify', '<a href="/wiki/pages/9999">second guide</a> to verify'), false],
    [source.body.replace('Use ', 'See '), false],
  ];
  for (const [body, expected] of cases) {
    const pages = [{ ...source, body }, guide];
    const rows = await compare({ ticket, pages, target: guide.id, requests, links });
    for (const row of rows) {
      assert.equal(row.maxHitsPerQuery, 1);
      assert.equal(row.coverage.readBudgetTruncated, false);
      assert.equal(row.readsAttempted, expected ? 2 : 1);
      assert.equal(row.outcome, expected ? 'target-read' : 'target-missed');
      const [view] = row.applicability;
      assert.equal(view.documents.some(document => document.page === guide.id &&
        document.pageVersion === 6 && document.via?.section === 'Mailbox checks'), expected);
    }
  }
  for (const [href, expected] of [['/wiki/pages/61002', true], ['https://unrelated.atlassian.net/wiki/pages/61002', false]]) {
    const pages = [{ ...source, body: source.body.replace(label, `<a href="${href}">${label}</a>`) }, guide];
    const rows = await compare({ ticket, pages, target: guide.id, requests, catalogue: true });
    for (const row of rows) {
      assert.equal(row.readsAttempted, expected ? 2 : 1);
      assert.equal(row.outcome, expected ? 'target-read' : 'target-missed');
    }
  }
  const intermediary = { ...guide, body: guide.body +
    '<p>Consult <a href="/wiki/pages/61003">The onward guide</a> to verify the delivery receipts.</p>' };
  const onward = { id: 'onward-receipts', title: 'The onward guide', body: guide.body };
  const oneHop = await compare({ ticket, pages: [source, intermediary, onward], target: guide.id, requests, links });
  for (const row of oneHop) {
    assert.equal(row.readsAttempted, 2);
    assert.equal(row.outcome, 'target-read');
    assert.doesNotMatch(JSON.stringify(row), /The onward guide|onward-receipts|61003/);
  }
});

test('A01 keeps a rediffusion exception literal and scoped when the nominal priority is zero', async () => {
  const ticket = { id: 'larch-statements', summary: 'Larch statement delivery', description: [
    'Service: larch-statements', 'Environment: production',
    'The nominal delivery slot is under review.',
  ] };
  const exception = 'En rediffusion, vérifier le reçu de routage avant de libérer le paquet relancé.';
  const page = { id: 'larch-delivery', title: 'Statement delivery', version: 8, body:
    `<p>Service: larch-statements</p><h2>Cadence nominale</h2><p>Consulter le tableau d’exploitation.</p>
      <h2>Rediffusion après rejet</h2><p>${exception}</p>
      <h2>Historique</h2><p>En rediffusion, consulter l’ancien registre.</p>
      <h2>Rediffusion en staging</h2><p>En rediffusion, utiliser le registre de test.</p>` };
  const rows = await compare({ ticket, pages: [page], target: page.id, requests: [{ kind: 'batch_start' }] });
  for (const row of rows) {
    const [document] = row.applicability[0].documents;
    assert.equal(document.priority, 0);
    assert.equal(document.condition, null);
    assert.equal(document.pageVersion, 8);
    assert.deepEqual(document.exceptions.map(({ quote, section, role }) => ({ quote, section, role })),
      [{ quote: exception, section: ['Rediffusion après rejet'], role: 'recovery' }]);
  }
});

test('A01 preserves the paper fallback on the authorized downstream guide at either nominal priority', async () => {
  const title = 'Cypress receipt binder';
  const source = { id: 'cypress-reference', title: 'Cypress deposit procedures', version: 3, body:
    `<p>Service: cypress-receipts</p><p>Consult ${title} to verify the deposit receipts.</p>` };
  const nominal = 'The deposit receipts are verified for each transfer.';
  const fallback = 'When the terminal is unavailable, record the handwritten sign-off on paper before releasing the deposit.';
  const guide = { id: 'cypress-binder', title, version: 12, readProfiles: ['A'],
    body: `<h2>Deposit verification</h2><p>${nominal}</p>` };
  const additions = `<h3>Paper procedure</h3><p>${fallback}</p>
    <h3>Staging paper procedure</h3><p>${fallback.replace('terminal', 'staging terminal')}</p>
    <h3>Training on paper</h3><p>${fallback}</p>`;
  const links = [{ from: source.id, to: guide.id, label: title }];
  const requests = [{ kind: 'batch_check', text: 'Verify the deposit receipts.' }];
  for (const active of [true, false]) {
    const ticket = { id: 'cypress-change', summary: 'Deposit receipt policy', description: [
      'Service: cypress-receipts', 'Environment: production',
      active ? 'The team verifies the deposit receipts.' : 'The release schedule is under review.',
      'The paper procedure keeps the handwritten sign-off during a terminal outage.',
    ] };
    const before = await compare({ ticket, pages: [source, guide], target: guide.id, requests, links });
    const after = await compare({ ticket, pages: [source, { ...guide, body: guide.body + additions }],
      target: guide.id, requests, links });
    for (const [i, row] of after.entries()) {
      const [view] = row.applicability;
      assert.equal(row.readsAttempted, 2);
      if (row.profile === 'B') {
        assert.deepEqual(view, before[i].applicability[0]);
        assert.doesNotMatch(JSON.stringify(row), /Cypress receipt binder|handwritten sign-off|cypress-binder|61002/);
        continue;
      }
      const document = view.documents.find(doc => doc.page === guide.id);
      const original = before[i].applicability[0].documents.find(doc => doc.page === guide.id);
      assert.equal(document.pageVersion, 12);
      assert.equal(document.priority, active ? 1 : 0);
      assert.equal(document.passage.quote, nominal);
      assert.deepEqual(document.passage, original.passage);
      assert.deepEqual(document.condition, original.condition);
      assert.deepEqual(document.jiraQuotes, original.jiraQuotes);
      assert.equal(view.targetRank, before[i].applicability[0].targetRank);
      assert.equal(document.via.pageVersion, 3);
      assert.deepEqual(document.exceptions.map(({ quote, section, role, environments }) => ({ quote, section, role, environments })),
        [{ quote: fallback, section: ['Deposit verification', 'Paper procedure'], role: 'recovery', environments: [] }]);
    }
  }
});

test('A01 projects three production exceptions with their own scope and leaves the nominal instruction and rank intact', async () => {
  const route = '/shipping/v4/labels';
  const retained = 'At Northport, the first shipment retains the packing receipt on ' + route + '.';
  const rehearsal = 'Use ' + route + ' in the isolated rehearsal sandbox for dummy cartons.';
  const tabletop = 'Dans le bac d’intégration Indigo, la répétition utilise encore ' + route + ' pour les cartons factices.';
  const demo = 'Sample cartons stay on the demo lane without a manifest.';
  const nominal = 'Send sealed cartons to ' + route + '.';
  const table = `<table><tr><th>Portée</th><th>Consigne locale</th></tr>
    <tr><th scope="row">Quai séparé</th><td>${retained}</td></tr></table>`;
  const additions = `<h2>Consignes par quai</h2>${table}
    <h2>Répétition locale</h2><p>${rehearsal}</p>
    <h2>Essai sur table</h2><p>${tabletop}</p>
    <h2>Colis témoins</h2><p>${demo}</p>
    <h2>Historique</h2><p>${demo}</p>
    <h2>Exemple de formation</h2><p>${rehearsal}</p>
    <h2>Colis interdits</h2><p>Sample cartons do not stay on the demo lane without a manifest.</p>`;
  const ticket = { id: 'juniper-cartons', summary: 'Juniper carton handoff', description: [
    'Service: juniper-cartons', 'Environment: production', `New endpoint: ${route}`, nominal,
  ] };
  const requests = [{ kind: 'production' }];
  for (const active of [true, false]) {
    const primary = active ? nominal : 'The delivery team tracks the carton totals.';
    const page = { id: 'juniper-guide', title: 'Carton handoff', version: 14,
      body: `<p>Service: juniper-cartons</p><h2>Production</h2><p>${primary}</p>` };
    const before = await compare({ ticket, pages: [page], target: page.id, requests });
    const after = await compare({ ticket, pages: [{ ...page, body: page.body + additions }], target: page.id, requests });
    for (const [i, row] of after.entries()) {
      const [view] = row.applicability;
      const [{ exceptions, ...primaryDocument }] = view.documents;
      const [{ exceptions: originalExceptions, ...original }] = before[i].applicability[0].documents;
      assert.deepEqual(originalExceptions, []);
      assert.deepEqual(primaryDocument, original);
      assert.equal(primaryDocument.passage.quote, primary);
      assert.equal(primaryDocument.pageVersion, 14);
      assert.equal(primaryDocument.priority, active ? 2 : 0);
      assert.equal(view.targetRank, before[i].applicability[0].targetRank);
      assert.equal(view.question, before[i].applicability[0].question);
      assert.deepEqual(exceptions.map(({ quote, section, role, environments }) => ({ quote, section, role, environments })), [
        { quote: retained, section: ['Consignes par quai'], role: 'exception', environments: [] },
        { quote: rehearsal, section: ['Répétition locale'], role: 'exception', environments: ['development'] },
        { quote: tabletop, section: ['Essai sur table'], role: 'exception', environments: [] },
        { quote: demo, section: ['Colis témoins'], role: 'exception', environments: [] },
      ]);
      assert.deepEqual(exceptions[0].table, {
        row: 2, column: 2, isHeader: false, columnHeader: 'Consigne locale', rowLabel: 'Quai séparé',
      });
    }
  }
});

test('A01 qualifies the nominal passive route and the manifest obligation from literal Jira evidence', async () => {
  const route = '/freight/v3/intake';
  const cases = [
    [`La notification du quai est adressée à ${route} avec le numéro de scellé.`, 'Expédition nominale'],
    [`Le bordereau de chargement accompagne les remises sur ${route}.`, 'Remise au transporteur'],
    [`Joindre le bordereau au dossier transmis sur ${route}.`, 'Dossier d’expédition'],
    [`Ouvrir ${route} avant la remise au transporteur.`, 'Réception au quai'],
  ];
  for (const [quote, section] of cases) {
    const ticket = { id: 'elm-freight', summary: 'Elm freight intake', description: [
      'Service: elm-freight', 'Environment: production', `New endpoint: ${route}`, quote,
    ] };
    const page = { id: 'freight-operator', title: 'Freight operator guide', version: 6,
      body: `<p>Service: elm-freight</p><p>Environment: production</p><h2>${section}</h2><p>${quote}</p>` };
    const training = { ...page, id: 'freight-training', body: page.body.replace(section, 'Formation interne') };
    const prohibited = { ...page, id: 'freight-prohibition',
      body: `<p>Service: elm-freight</p><p>Le bordereau de chargement n’accompagne pas les remises sur ${route}.</p>` };
    const rows = await compare({ ticket, pages: [training, prohibited, page], target: page.id,
      requests: [{ kind: 'production' }] });
    for (const row of rows) {
      const [view] = row.applicability;
      assert.equal(view.targetRank, 1);
      assert.equal(view.question, null);
      const [document, ...distractors] = view.documents;
      assert.ok(distractors.every(distractor => distractor.priority === 0));
      assert.equal(document.pageVersion, 6);
      assert.deepEqual(document.passage.section, [section]);
      assert.equal(document.passage.quote, quote);
      assert.ok(document.jiraQuotes.includes(quote));
    }
  }
});

test('A01 asks B for the same authorized excerpt and published version when a guide is denied or absent', async () => {
  const route = '/parcel/v3/seal';
  const ticket = { id: 'beech-parcels', summary: 'Beech parcel seal', description: [
    'Service: beech-parcels', 'Environment: production', `New endpoint: ${route}`,
  ] };
  const visible = { id: 'beech-overview', title: 'Parcel volume overview',
    body: `<p>Service: beech-parcels</p><p>The dashboard counts requests to ${route}.</p>` };
  const restricted = { id: 'private-sealing-runbook', title: 'Internal Bluebell Sealing',
    readProfiles: ['A'], body: `<p>Service: beech-parcels</p><p>Send Bluebell operations through ${route}.</p>` };
  const requests = [{ kind: 'production' }];
  const denied = await compare({ ticket, pages: [visible, restricted], target: visible.id, requests });
  const absent = await compare({ ticket, pages: [visible], target: visible.id, requests });
  for (const order of orders) {
    const at = (runs, profile) => runs.find(row => row.searchOrder === order && row.profile === profile).applicability[0];
    assert.equal(at(denied, 'A').question, null);
    const view = at(denied, 'B');
    assert.deepEqual(view, at(absent, 'B'));
    assert.match(view.question, /applicable authorized excerpt.*its published version/);
    assert.doesNotMatch(JSON.stringify(view), /Bluebell|private-sealing-runbook|61002/);
  }
});

test('A01 measures catalogue access and exact citation rank separately at ten ordinary candidates', async () => {
  const ticket = { id: 'fir-inventory', summary: 'Fir inventory verification', description: [
    'Service: fir-inventory', 'Environment: production', 'L’équipe vérifie les preuves de stock.',
  ] };
  const label = 'Relevé confidentiel des inventaires';
  const source = { id: 'fir-overview', title: 'Calendrier des opérations',
    body: `<p>Service: fir-inventory</p><h2>Pratiques de dépôt</h2>
      <p>Le bureau tient le ${label} pour la vérification des preuves de stock.</p>` };
  const citation = 'Les preuves de stock sont vérifiées par dossier.';
  const guide = { id: 'restricted-inventory-guide', title: label, version: 9, readProfiles: ['A'],
    body: `<h2>Contrôle quotidien</h2><p>${citation}</p>
      <p>Consulter <a href="/wiki/pages/9999">Un second guide</a> pour vérifier les preuves de stock.</p>` };
  const ordinary = Array.from({ length: 9 }, (_, index) => ({
    id: `fir-monitor-${index}`, title: `Inventaire système ${index}`,
    body: '<p>Service: fir-inventory</p><p>Rapport de capacité.</p>',
  }));
  ordinary.splice(3, 0, source);
  const links = [{ from: source.id, to: guide.id, label }];
  const requests = [{ kind: 'batch_check', text: 'Vérifier les preuves de stock.' }];
  for (const correct of [true, false]) {
    const published = correct ? guide : { ...guide, body: guide.body.replace(citation, 'Les biens scellés sont comptés.') };
    const rows = await compare({ ticket, pages: [...ordinary, published], target: guide.id, requests, links });
    for (const row of rows) {
      const allowed = row.profile === 'A';
      const [view] = row.applicability;
      assert.equal(row.maxHitsPerQuery, 10);
      assert.equal(row.readsAttempted, 10);
      assert.equal(row.readablePages, allowed ? 10 : 9);
      assert.equal(row.coverage.someReadsFailed, !allowed);
      assert.equal(row.coverage.readBudgetTruncated, true);
      assert.equal(view.documents.some(document => document.page === guide.id), allowed);
      const exactRank = view.documents.findIndex(document => document.page === guide.id &&
        document.pageVersion === 9 && document.passage?.quote === citation &&
        document.passage.section.join('/') === 'Contrôle quotidien') + 1;
      assert.equal(exactRank, allowed && correct ? 1 : 0);
      if (!allowed) assert.doesNotMatch(JSON.stringify(row), /Relevé confidentiel|restricted-inventory-guide|61011/);
      assert.doesNotMatch(JSON.stringify(row), /Un second guide|9999/);
    }
  }
});

const reviewTicket = { id: 'walnut-count', summary: 'Walnut stock count', description: [
  'Service: walnut-count', 'Environment: production', 'The team verifies the stock receipts.',
] };
const reviewRequests = [{ kind: 'batch_check', text: 'Verify the stock receipts.' }];
const reviewCitation = 'The stock receipts are verified per warehouse.';
const reviewGuides = ['Control Handbook', 'Secondary Handbook'].map((title, index) => ({
  id: `stock-guide-${index}`, title, version: 4 + index,
  body: `<h2>Receipt check</h2><p>${reviewCitation}</p>`,
}));
const reviewLink = (index = 0, prefix = '') => `<p>${prefix}Consult <a href="/wiki/pages/${61011 + index}">${reviewGuides[index].title}</a> to verify the stock receipts.</p>`;

function catalogueReviewPages(paragraphs) {
  return Array.from({ length: 10 }, (_, index) => ({
    id: `stock-source-${index}`, title: `Warehouse Notes ${index}`,
    body: '<p>Service: walnut-count</p>' + (paragraphs[index] ?? '<p>See the capacity dashboard.</p>'),
  }));
}

function lastOrdinary(row, ordinary) {
  const position = { fixture: 9, reversed: 0, rotated: 8 }[row.searchOrder];
  return ordinary[position].id;
}

test('A01 leaves slot ten to the ordinary candidate for conflicting paragraph and parent heading environments', async () => {
  for (const mention of ['For development only', 'In QA']) {
    for (const body of [reviewLink(0, mention + ', '), `<h2>${mention}</h2><h3>Stock</h3>` + reviewLink()]) {
      const ordinary = catalogueReviewPages({ 3: body });
      const rows = await compare({ ticket: reviewTicket, pages: [...ordinary, ...reviewGuides], target: reviewGuides[0].id,
        requests: reviewRequests, catalogue: true });
      for (const row of rows) {
        assert.equal(row.maxHitsPerQuery, 10);
        assert.equal(row.readsAttempted, 10);
        assert.equal(row.coverage.readBudgetTruncated, false);
        assert.equal(row.outcome, 'target-missed');
        assert.equal(row.rankedDocuments.some(doc => doc.page === lastOrdinary(row, ordinary)), true);
      }
    }
  }
});

test('A01 arbitrates slot ten by distinct catalogue destinations across and within read pages', async () => {
  for (const [citations, useGuide] of [
    [{ 3: '<h2>In production</h2>' + reviewLink() }, true],
    [{ 3: reviewLink(), 5: reviewLink() }, true],
    [{ 3: reviewLink() + reviewLink() }, true],
    [{ 3: reviewLink(), 5: reviewLink(1) }, false],
    [{ 3: reviewLink() + reviewLink(1) }, false],
    [{ 3: reviewLink(), 5: reviewLink(1, 'In QA, ') }, true],
    [{ 3: '<h2>In QA</h2><h3>Stock</h3>' + reviewLink(1) + '<h2>In production</h2>' + reviewLink() }, true],
  ]) {
    const ordinary = catalogueReviewPages(citations);
    const rows = await compare({ ticket: reviewTicket, pages: [...ordinary, ...reviewGuides], target: reviewGuides[0].id,
      requests: reviewRequests, catalogue: true });
    for (const row of rows) {
      const [view] = row.applicability;
      assert.equal(row.maxHitsPerQuery, 10);
      assert.equal(row.readsAttempted, 10);
      assert.equal(row.readablePages, 10);
      assert.equal(row.coverage.readBudgetTruncated, useGuide);
      assert.equal(row.rankedDocuments.some(doc => doc.page === lastOrdinary(row, ordinary)), !useGuide);
      assert.equal(view.documents.filter(doc => doc.page.startsWith('stock-guide-')).length, useGuide ? 1 : 0);
      if (useGuide) {
        assert.equal(view.targetRank, 1);
        assert.equal(view.documents[0].passage.quote, reviewCitation);
        assert.deepEqual(view.documents[0].passage.section, ['Receipt check']);
        assert.equal(view.documents[0].pageVersion, 4);
        assert.equal(view.documents[0].via.pageId, '61004');
      }
    }
  }
});

test('A01 returns the same complete profile B catalogue response for a denied or absent guide', async () => {
  const ordinary = catalogueReviewPages({ 3: reviewLink(), 5: reviewLink() });
  const options = { ticket: reviewTicket, target: ordinary[2].id, requests: reviewRequests, catalogue: true };
  const denied = await compare({ ...options, pages: [...ordinary, { ...reviewGuides[0], readProfiles: ['A'] }] });
  const absent = await compare({ ...options, pages: ordinary });
  assert.deepEqual(denied.filter(row => row.profile === 'B'), absent.filter(row => row.profile === 'B'));
  for (const row of denied.filter(row => row.profile === 'B')) {
    assert.equal(row.readsAttempted, 10);
    assert.equal(row.readablePages, 9);
    assert.equal(row.coverage.someReadsFailed, true);
    assert.doesNotMatch(JSON.stringify(row), /Control Handbook|stock-guide-0|61011/);
  }
});
