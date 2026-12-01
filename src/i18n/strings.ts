// Every word the game shows, in English, Italian and Spanish.
//
// English is the source: `en` defines the shape and the other two must match it (TypeScript
// says so if a key is missing). Entries that take values are small functions. Numbers and
// prices arrive already formatted for the language (src/game/format.ts), so a string never
// formats a number itself.
//
// The jokes are on purpose, in every language: "You suck!" is "Fai schifo!" and "¡Apestas!".

export const en = {
  // Header
  lightMode: 'Switch to light mode',
  darkMode: 'Switch to dark mode',
  howToPlay: 'How to play',
  bonusLink: 'Bonus link',
  newCasaIn: 'New casa in ',

  // How-to-play sheet
  rule1: 'Guess the asking price of today’s casa.',
  rule2: (tries: number, pct: number) => `You get ${tries} tries. Land within ±${pct}% to win.`,
  rule3: (pct: number) => `↑ go higher, ↓ go lower. Two arrows: you’re more than ${pct}% off.`,
  rule4: 'Every miss opens one more photo and clue.',
  rule5: (time: string) => `A new casa goes up every day at ${time}.`,
  letsPlay: 'Let’s play',
  language: 'Language',

  // No casa today
  noCasaTitle: 'No casa today',
  noCasaText: (time: string) => `The agent is on siesta. A fresh casa goes up for sale at ${time}.`,
  playYesterday: 'Play yesterday’s casa',

  // Past-day banner
  casaFrom: (date: string) => `Casa from ${date}`,
  todaysCasa: 'Today’s casa →',

  // Photo, zoom, map
  photoAlt: (country: string, n: number, total: number) => `House for sale in ${country}, photo ${n} of ${total}`,
  enlargePhoto: 'Enlarge photo',
  photoOf: (n: number, total: number) => `Photo ${n} of ${total}`,
  closePhoto: 'Close photo',
  prevPhoto: 'Previous photo',
  prevPhotoFirst: 'Previous photo (this is the first one)',
  nextPhoto: 'Next photo',
  nextPhotoLocked: 'Next photo (locked)',
  lockedNote: 'Locked — a wrong guess unlocks it',
  firstPhotoNote: 'This is the first photo',
  zoomAllUnlocked: ' · swipe or use the arrows',
  zoomMoreUnlock: ' · more unlock with each miss',
  showMap: 'Show the street map',
  showSatellite: 'Show satellite imagery',
  map: 'Map',
  satellite: 'Satellite',
  advertisement: 'Advertisement',
  stickyAdvertisement: 'Sticky advertisement',

  // Clues
  clues: 'Clues',
  cluesCount: (n: number, total: number) => `${n} of ${total}`,
  clueOf: (n: number, total: number, text: string) => `Clue ${n} of ${total}: ${text}`,
  clueLocked: (n: number) => `Clue ${n}, locked`,
  clueTile: (n: number) => `CLUE ${n}`,
  clueShutter: (n: number) => `Clue ${n}`,
  clueNew: 'NEW',

  // Price field
  yourGuess: 'Your guess',
  yourGuessLabel: 'Your price guess in euros',
  guess: 'Guess',
  fullPrice: (example: string) => `Enter the full price, e.g. ${example}`,
  alreadyTried: (price: string) => `You already tried ${price}`,
  lastTry: 'Last try — make it count',
  hint: 'Hint: ↑ - go higher · ↓ go lower · ↑↑/↓↓ go way higher/lower',

  // Tries
  yourTries: 'Your six tries',
  tooLow: 'too low',
  farTooLow: 'far too low',
  tooHigh: 'too high',
  farTooHigh: 'far too high',
  within: (pct: number) => `within ${pct}%`,
  tryGuess: (n: number, price: string, words: string) => `Try ${n}: ${price}, ${words}`,
  tryCurrent: (n: number) => `Try ${n}, current`,
  tryUnused: (n: number) => `Try ${n}, unused`,
  tryLocked: (n: number) => `Try ${n}, locked`,
  now: 'now',
  announce: (price: string, words: string, next: number, total: number) =>
    `${price} is ${words}. Try ${next} of ${total}.`,

  // Result card
  titleWin: 'Good job!',
  titleExact: 'Right on the money!',
  titleLoss: 'You suck!',
  askingPrice: 'ASKING PRICE',
  summaryExact: (tryN: number) => `The exact price, on try ${tryN}. Unreal.`,
  summaryWin: (pct: number, tryN: number) => `You were ${pct}% off · solved on try ${tryN}`,
  summaryLoss: (price: string, pct: number) => `Closest guess ${price} · ${pct}% off`,
  viewListing: 'View listing ↗',
  nextCasa: 'Next casa ',

  // Verdict
  verdictQuestion: 'Steal, fair or rip-off?',
  steal: 'Steal',
  fair: 'Fair',
  ripoff: 'Rip-off',
  votes: (n: string) => `${n} votes`,
  oneVote: '1 vote',
  firstVote: 'First vote: yours',
  verdictPct: (pct: number) => `${pct}% of players`,

  // Sharing
  copyResult: 'Copy result',
  copied: 'Copied!',
  shareOn: (where: string) => `Share on ${where}`,
  copyFor: (where: string) => `Copy for ${where}`,
  moreOptions: 'More ways to share',
  toastCopied: 'Result copied — paste it anywhere',
  toastCopiedFor: (where: string) => `Copied. Paste it in ${where}`,
  copyTitle: 'Copy your result',
  copySub: 'Your browser blocked automatic copying. Select the text below and copy it.',
  yourResult: 'Your result',
  done: 'Done',

  // The share text
  shareLoss: 'Look how much I suck!',
  shareExact: '🎯 RIGHT ON THE MONEY! (0% off)',
  shareOff: (pct: number) => `🎯 I was ${pct}% off`,
  shareVerdict: 'My verdict:',
  shareSteal: 'STEAL 🤑',
  shareFair: 'Fair price 🤝',
  shareRipoff: 'RIP-OFF 🚨',

  // The two rows under the game (index.html carries the English copy)
  aboutTitle: 'About Guess My Casa',
  about1:
    'Guess My Casa is a free daily house price guessing game. Every day one real home that is up for sale goes on the board. Most are in Italy, with the odd one in Spain, Greece or Finland.',
  about2:
    'The price you are guessing is the real asking price from the listing. Once the game is over you can open the listing and look around the house yourself.',
  about3: (time: string) =>
    `A new casa goes up every day at ${time} Kyiv time. When you are done, you can share your result without giving the price away.`,
  howTitle: 'How to play',
  how1: 'Look at the photo and the clue, then guess the asking price of today’s casa.',
  how2: (tries: number, pct: number) => `You get ${tries} tries. Land within ${pct}% of the price and you win.`,
  how3: (pct: number) =>
    `Miss, and an arrow points the way: ↑ go higher, ↓ go lower. Two arrows mean you are more than ${pct}% off.`,
  how4: 'Every miss opens one more photo and one more clue.',
  how5: (time: string) => `Come back tomorrow. A new casa goes up every day at ${time} Kyiv time.`,
  pageTitle: 'Guess My Casa: Daily House Price Guessing Game',
};

export type Strings = typeof en;

export const it: Strings = {
  lightMode: 'Passa al tema chiaro',
  darkMode: 'Passa al tema scuro',
  howToPlay: 'Come si gioca',
  bonusLink: 'Link bonus',
  newCasaIn: 'Nuova casa tra ',

  rule1: 'Indovina il prezzo richiesto della casa di oggi.',
  rule2: (tries, pct) => `Hai ${tries} tentativi. Vinci se ci vai entro il ±${pct}%.`,
  rule3: (pct) => `↑ più alto, ↓ più basso. Due frecce: sei fuori di oltre il ${pct}%.`,
  rule4: 'A ogni errore si sbloccano una foto e un indizio in più.',
  rule5: (time) => `Ogni giorno alle ${time} arriva una nuova casa.`,
  letsPlay: 'Giochiamo',
  language: 'Lingua',

  noCasaTitle: 'Oggi niente casa',
  noCasaText: (time) => `L’agente fa la pennichella. Una nuova casa va in vendita alle ${time}.`,
  playYesterday: 'Gioca la casa di ieri',

  casaFrom: (date) => `Casa del ${date}`,
  todaysCasa: 'La casa di oggi →',

  photoAlt: (country, n, total) => `Casa in vendita in ${country}, foto ${n} di ${total}`,
  enlargePhoto: 'Ingrandisci la foto',
  photoOf: (n, total) => `Foto ${n} di ${total}`,
  closePhoto: 'Chiudi la foto',
  prevPhoto: 'Foto precedente',
  prevPhotoFirst: 'Foto precedente (questa è la prima)',
  nextPhoto: 'Foto successiva',
  nextPhotoLocked: 'Foto successiva (bloccata)',
  lockedNote: 'Bloccata: la sblocchi con un tentativo sbagliato',
  firstPhotoNote: 'Questa è la prima foto',
  zoomAllUnlocked: ' · scorri o usa le frecce',
  zoomMoreUnlock: ' · se ne sblocca una a ogni errore',
  showMap: 'Mostra la mappa stradale',
  showSatellite: 'Mostra la vista satellitare',
  map: 'Mappa',
  satellite: 'Satellite',
  advertisement: 'Pubblicità',
  stickyAdvertisement: 'Pubblicità fissa',

  clues: 'Indizi',
  cluesCount: (n, total) => `${n} di ${total}`,
  clueOf: (n, total, text) => `Indizio ${n} di ${total}: ${text}`,
  clueLocked: (n) => `Indizio ${n}, bloccato`,
  clueTile: (n) => `INDIZIO ${n}`,
  clueShutter: (n) => `Indizio ${n}`,
  clueNew: 'NUOVO',

  yourGuess: 'Il tuo prezzo',
  yourGuessLabel: 'Il prezzo che proponi, in euro',
  guess: 'Prova',
  fullPrice: (example) => `Scrivi il prezzo intero, per es. ${example}`,
  alreadyTried: (price) => `Hai già provato ${price}`,
  lastTry: 'Ultimo tentativo: fallo contare',
  hint: 'Suggerimento: ↑ più alto · ↓ più basso · ↑↑/↓↓ molto più alto/basso',

  yourTries: 'I tuoi sei tentativi',
  tooLow: 'troppo basso',
  farTooLow: 'decisamente troppo basso',
  tooHigh: 'troppo alto',
  farTooHigh: 'decisamente troppo alto',
  within: (pct) => `entro il ${pct}%`,
  tryGuess: (n, price, words) => `Tentativo ${n}: ${price}, ${words}`,
  tryCurrent: (n) => `Tentativo ${n}, in corso`,
  tryUnused: (n) => `Tentativo ${n}, non usato`,
  tryLocked: (n) => `Tentativo ${n}, bloccato`,
  now: 'ora',
  announce: (price, words, next, total) => `${price} è ${words}. Tentativo ${next} di ${total}.`,

  titleWin: 'Ben fatto!',
  titleExact: 'Prezzo esatto!',
  titleLoss: 'Fai schifo!',
  askingPrice: 'PREZZO RICHIESTO',
  summaryExact: (tryN) => `Il prezzo esatto, al tentativo ${tryN}. Pazzesco.`,
  summaryWin: (pct, tryN) => `Fuori del ${pct}% · indovinato al tentativo ${tryN}`,
  summaryLoss: (price, pct) => `Il più vicino: ${price} · fuori del ${pct}%`,
  viewListing: 'Vedi l’annuncio ↗',
  nextCasa: 'Prossima casa ',

  verdictQuestion: 'Affare, giusto o fregatura?',
  steal: 'Affare',
  fair: 'Giusto',
  ripoff: 'Fregatura',
  votes: (n) => `${n} voti`,
  oneVote: '1 voto',
  firstVote: 'Primo voto: il tuo',
  verdictPct: (pct) => `${pct}% dei giocatori`,

  copyResult: 'Copia il risultato',
  copied: 'Copiato!',
  shareOn: (where) => `Condividi su ${where}`,
  copyFor: (where) => `Copia per ${where}`,
  moreOptions: 'Altri modi per condividere',
  toastCopied: 'Risultato copiato: incollalo dove vuoi',
  toastCopiedFor: (where) => `Copiato: incollalo su ${where}`,
  copyTitle: 'Copia il tuo risultato',
  copySub: 'Il browser ha bloccato la copia automatica. Seleziona il testo qui sotto e copialo.',
  yourResult: 'Il tuo risultato',
  done: 'Fatto',

  shareLoss: 'Guarda quanto faccio schifo!',
  shareExact: '🎯 PREZZO ESATTO! (0% di scarto)',
  shareOff: (pct) => `🎯 Ho sbagliato del ${pct}%`,
  shareVerdict: 'Il mio verdetto:',
  shareSteal: 'AFFARE 🤑',
  shareFair: 'Prezzo giusto 🤝',
  shareRipoff: 'FREGATURA 🚨',

  aboutTitle: 'Cos’è Guess My Casa',
  about1:
    'Guess My Casa è un gioco quotidiano e gratuito in cui indovini il prezzo delle case. Ogni giorno arriva una casa vera, in vendita davvero. Quasi sempre in Italia, ogni tanto in Spagna, in Grecia o in Finlandia.',
  about2:
    'Il prezzo da indovinare è quello richiesto nell’annuncio vero. A fine partita puoi aprire l’annuncio e guardarti la casa con calma.',
  about3: (time) =>
    `Ogni giorno alle ${time} (ora di Kyiv) arriva una nuova casa. Quando hai finito puoi condividere il risultato senza svelare il prezzo.`,
  howTitle: 'Come si gioca',
  how1: 'Guarda la foto e l’indizio, poi indovina il prezzo richiesto della casa di oggi.',
  how2: (tries, pct) => `Hai ${tries} tentativi. Se arrivi entro il ${pct}% del prezzo, vinci.`,
  how3: (pct) =>
    `Se sbagli, una freccia ti indica la direzione: ↑ più alto, ↓ più basso. Due frecce vogliono dire che sei fuori di oltre il ${pct}%.`,
  how4: 'A ogni errore si sbloccano una foto e un indizio in più.',
  how5: (time) => `Torna domani. Ogni giorno alle ${time} (ora di Kyiv) arriva una nuova casa.`,
  pageTitle: 'Guess My Casa: indovina il prezzo della casa, ogni giorno',
};

export const es: Strings = {
  lightMode: 'Cambiar al tema claro',
  darkMode: 'Cambiar al tema oscuro',
  howToPlay: 'Cómo se juega',
  bonusLink: 'Enlace extra',
  newCasaIn: 'Nueva casa en ',

  rule1: 'Adivina el precio de venta de la casa de hoy.',
  rule2: (tries, pct) => `Tienes ${tries} intentos. Ganas si te quedas a ±${pct}%.`,
  rule3: (pct) => `↑ más alto, ↓ más bajo. Dos flechas: te pasas de más del ${pct}%.`,
  rule4: 'Cada fallo desbloquea una foto y una pista más.',
  rule5: (time) => `Cada día a las ${time} sale una casa nueva.`,
  letsPlay: 'A jugar',
  language: 'Idioma',

  noCasaTitle: 'Hoy no hay casa',
  noCasaText: (time) => `El agente está echando la siesta. A las ${time} sale a la venta una casa nueva.`,
  playYesterday: 'Juega la casa de ayer',

  casaFrom: (date) => `Casa del ${date}`,
  todaysCasa: 'La casa de hoy →',

  photoAlt: (country, n, total) => `Casa en venta en ${country}, foto ${n} de ${total}`,
  enlargePhoto: 'Ampliar la foto',
  photoOf: (n, total) => `Foto ${n} de ${total}`,
  closePhoto: 'Cerrar la foto',
  prevPhoto: 'Foto anterior',
  prevPhotoFirst: 'Foto anterior (esta es la primera)',
  nextPhoto: 'Foto siguiente',
  nextPhotoLocked: 'Foto siguiente (bloqueada)',
  lockedNote: 'Bloqueada: se desbloquea con un fallo',
  firstPhotoNote: 'Esta es la primera foto',
  zoomAllUnlocked: ' · desliza o usa las flechas',
  zoomMoreUnlock: ' · cada fallo desbloquea otra',
  showMap: 'Mostrar el mapa de calles',
  showSatellite: 'Mostrar la vista de satélite',
  map: 'Mapa',
  satellite: 'Satélite',
  advertisement: 'Publicidad',
  stickyAdvertisement: 'Publicidad fija',

  clues: 'Pistas',
  cluesCount: (n, total) => `${n} de ${total}`,
  clueOf: (n, total, text) => `Pista ${n} de ${total}: ${text}`,
  clueLocked: (n) => `Pista ${n}, bloqueada`,
  clueTile: (n) => `PISTA ${n}`,
  clueShutter: (n) => `Pista ${n}`,
  clueNew: 'NUEVA',

  yourGuess: 'Tu precio',
  yourGuessLabel: 'Tu precio, en euros',
  guess: 'Probar',
  fullPrice: (example) => `Escribe el precio entero, p. ej. ${example}`,
  alreadyTried: (price) => `Ya has probado ${price}`,
  lastTry: 'Último intento: que cuente',
  hint: 'Consejo: ↑ más alto · ↓ más bajo · ↑↑/↓↓ mucho más alto/bajo',

  yourTries: 'Tus seis intentos',
  tooLow: 'demasiado bajo',
  farTooLow: 'muy por debajo',
  tooHigh: 'demasiado alto',
  farTooHigh: 'muy por encima',
  within: (pct) => `dentro del ${pct}%`,
  tryGuess: (n, price, words) => `Intento ${n}: ${price}, ${words}`,
  tryCurrent: (n) => `Intento ${n}, en curso`,
  tryUnused: (n) => `Intento ${n}, sin usar`,
  tryLocked: (n) => `Intento ${n}, bloqueado`,
  now: 'ahora',
  announce: (price, words, next, total) => `${price} es ${words}. Intento ${next} de ${total}.`,

  titleWin: '¡Bien hecho!',
  titleExact: '¡Precio exacto!',
  titleLoss: '¡Apestas!',
  askingPrice: 'PRECIO DE VENTA',
  summaryExact: (tryN) => `El precio exacto, en el intento ${tryN}. Increíble.`,
  summaryWin: (pct, tryN) => `Te desviaste un ${pct}% · acertado en el intento ${tryN}`,
  summaryLoss: (price, pct) => `Lo más cerca: ${price} · a un ${pct}%`,
  viewListing: 'Ver el anuncio ↗',
  nextCasa: 'Próxima casa ',

  verdictQuestion: '¿Chollo, justo o timo?',
  steal: 'Chollo',
  fair: 'Justo',
  ripoff: 'Timo',
  votes: (n) => `${n} votos`,
  oneVote: '1 voto',
  firstVote: 'Primer voto: el tuyo',
  verdictPct: (pct) => `${pct}% de los jugadores`,

  copyResult: 'Copiar el resultado',
  copied: '¡Copiado!',
  shareOn: (where) => `Compartir en ${where}`,
  copyFor: (where) => `Copiar para ${where}`,
  moreOptions: 'Más formas de compartir',
  toastCopied: 'Resultado copiado: pégalo donde quieras',
  toastCopiedFor: (where) => `Copiado: pégalo en ${where}`,
  copyTitle: 'Copia tu resultado',
  copySub: 'Tu navegador ha bloqueado la copia automática. Selecciona el texto de abajo y cópialo.',
  yourResult: 'Tu resultado',
  done: 'Hecho',

  shareLoss: '¡Mira cómo apesto!',
  shareExact: '🎯 ¡PRECIO EXACTO! (0% de error)',
  shareOff: (pct) => `🎯 Me quedé a un ${pct}%`,
  shareVerdict: 'Mi veredicto:',
  shareSteal: 'CHOLLO 🤑',
  shareFair: 'Precio justo 🤝',
  shareRipoff: 'TIMO 🚨',

  aboutTitle: 'Qué es Guess My Casa',
  about1:
    'Guess My Casa es un juego diario y gratis en el que adivinas el precio de una casa. Cada día sale una casa real que está a la venta. Casi siempre en Italia, y de vez en cuando en España, Grecia o Finlandia.',
  about2:
    'El precio que adivinas es el precio de venta real del anuncio. Al acabar la partida puedes abrir el anuncio y ver la casa con calma.',
  about3: (time) =>
    `Cada día a las ${time} (hora de Kyiv) sale una casa nueva. Cuando acabes, puedes compartir tu resultado sin desvelar el precio.`,
  howTitle: 'Cómo se juega',
  how1: 'Mira la foto y la pista, y adivina el precio de venta de la casa de hoy.',
  how2: (tries, pct) => `Tienes ${tries} intentos. Si te quedas a menos del ${pct}% del precio, ganas.`,
  how3: (pct) =>
    `Si fallas, una flecha te marca el camino: ↑ más alto, ↓ más bajo. Dos flechas quieren decir que te desvías más del ${pct}%.`,
  how4: 'Cada fallo desbloquea una foto y una pista más.',
  how5: (time) => `Vuelve mañana. Cada día a las ${time} (hora de Kyiv) sale una casa nueva.`,
  pageTitle: 'Guess My Casa: adivina el precio de la casa, cada día',
};
