/* 5AHub — Libri di testo 5A INF a.s. 2026/27 e piattaforme per aprire gli ebook.
   Usato sia dal sito (sezione Ebook) sia dalla lavagna (lavagna.html).
   Per cambiare un libro o un link basta modificare questo file. */
window.HUB_LIBRI = Object.freeze({
  anno: '2026/27',
  // Piattaforma ufficiale di ogni editore. "come": dove si trova il codice per attivare l'ebook.
  piattaforme: {
    hub: {nome: 'HUB Scuola', url: 'https://www.hubscuola.it/', app: 'HUB Young', come: 'Attiva libro → codice PIN in seconda di copertina'},
    bsmart: {nome: 'bSmart', url: 'https://www.bsmart.it/', app: 'My bSmart', come: 'Attiva un libro → scegli l\'editore → codice sul bollino'},
    zanichelli: {nome: 'myZanichelli', url: 'https://my.zanichelli.it/', app: 'Booktab', come: 'Attiva → codice sul bollino argentato SIAE'},
    pearson: {nome: 'Pearson English Portal', url: 'https://english.com/activate', app: 'Pearson English', come: 'Codice studente monouso sulla copertina'},
    eli: {nome: 'ELi Digital Hub', url: 'https://www.elionline.com/eli-digital-hub/', app: 'ELiDigiBook', come: 'Activate a book (utenti italiani) → codice nel libro'},
    flowbooks: {nome: 'Flowbooks', url: 'https://www.flowbooks.it/', app: 'Flowbooks', come: 'Profilo → «Hai un codice?» → codice sul bollino'},
    macmillan: {nome: 'Macmillan Everywhere', url: 'https://www.macmillaneducationeverywhere.com/', app: 'MEE', come: 'Register → Activate → codice nel libro'}
  },
  // Elenco ufficiale dei libri di testo della 5AINF (ITSOS Marie Curie).
  materie: [
    {materia: 'Italiano', libri: [
      {titolo: 'Il bello della letteratura', autori: 'Sambugar, Salà', editore: 'La Nuova Italia', piattaforma: 'hub'}]},
    {materia: 'Storia', libri: [
      {titolo: 'Noi di ieri, noi di domani · vol. 3', autori: 'Barbero, Frugoni, Sclarandis', editore: 'Zanichelli', piattaforma: 'zanichelli'}]},
    {materia: 'Inglese', libri: [
      {titolo: 'Bit by Bit (N.E.)', autori: 'Ardu, Palmer, Bellino', editore: 'Edisco', piattaforma: 'flowbooks', nota: 'English for ICT'},
      {titolo: 'Skillful 3 · Listening & Speaking', autori: 'AA VV', editore: 'Macmillan', piattaforma: 'macmillan'},
      {titolo: 'Into Focus B1+', autori: 'AA VV', editore: 'Pearson Longman', piattaforma: 'pearson'},
      {titolo: 'Grammar Evolution', autori: 'Iandelli, Wallen, Wallen', editore: 'ELI', piattaforma: 'eli', nota: 'Grammatica'}]},
    {materia: 'Matematica', libri: [
      {titolo: 'Matematica.verde 3ª ed. · 4A + 4B', autori: 'Bergamini, Barozzi, Trifone', editore: 'Zanichelli', piattaforma: 'zanichelli'}]},
    {materia: 'Informatica', libri: [
      {titolo: 'Syntax · Database e linguaggio SQL', autori: 'Lorenzi, Cavalli', editore: 'Atlas', piattaforma: 'bsmart', nota: 'Consigliato'}]},
    {materia: 'Sistemi e reti', libri: [
      {titolo: 'Internetworking', autori: 'Baldino, Rondano, Spano', editore: 'Juvenilia Scuola', piattaforma: 'hub', nota: 'Consigliato'}]},
    {materia: 'T.P.S.I.', libri: [
      {titolo: 'Project Work', autori: 'Iacobelli, Baldino, Rondano', editore: 'Juvenilia Scuola', piattaforma: 'hub'}]},
    {materia: 'Scienze motorie', libri: [
      {titolo: 'Più movimento slim', autori: 'Fiorini, Coretti, Bocchi', editore: 'Marietti Scuola', piattaforma: 'hub'}]},
    {materia: 'Religione', libri: [
      {titolo: 'Tutti i colori della vita', autori: 'Solinas', editore: 'SEI', piattaforma: 'bsmart'}]}
  ]
});
