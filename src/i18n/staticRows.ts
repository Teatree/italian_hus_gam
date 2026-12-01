import { useEffect } from 'react';
import { FAR_THRESHOLD, MAX_TRIES, RESET_HOUR, TOLERANCE } from '../admin';
import { strings, type Lang } from '.';

// The "About Guess My Casa" and "How to play" rows are plain HTML in index.html, in English,
// so their words are in the page before any script runs. Once the app is up they follow the
// page language: their text is swapped in place, keeping each row open or closed as it was.
// Only text nodes change (no markup is built from strings), and English puts back the
// original words.

const pct = (fraction: number) => Math.round(fraction * 100);
const time = `${String(RESET_HOUR).padStart(2, '0')}:00`;

function texts(lang: Lang) {
  const t = strings(lang);
  return {
    about: { title: t.aboutTitle, body: [t.about1, t.about2, t.about3(time)] },
    how: {
      title: t.howTitle,
      body: [t.how1, t.how2(MAX_TRIES, pct(TOLERANCE)), t.how3(pct(FAR_THRESHOLD)), t.how4, t.how5(time)],
    },
  };
}

function fill(row: Element | undefined, part: { title: string; body: string[] }) {
  if (!row) return;
  const h2 = row.querySelector('summary h2');
  if (h2) h2.textContent = part.title;
  const items = row.querySelectorAll('.foot__body p, .foot__body li');
  items.forEach((el, i) => {
    if (part.body[i] !== undefined) el.textContent = part.body[i];
  });
}

export function useStaticRows(lang: Lang) {
  useEffect(() => {
    const rows = document.querySelectorAll('.foot .foot__row');
    const { about, how } = texts(lang);
    fill(rows[0], about);
    fill(rows[1], how);
    document.querySelector('.foot')?.setAttribute('lang', lang);
  }, [lang]);
}
