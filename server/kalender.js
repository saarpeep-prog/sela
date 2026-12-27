/*
 * GET /api/kalender?aeg=0730&algus=20270101 – igapäevase lugemise meeldetuletus telefoni kalendrisse (.ics).
 * iPhone avab sama aadressi webcal:// kaudu otse Kalendri äpis (tellitud kalender); mujal laaditakse fail alla. Midagi ei salvestata.
 * Kellaaeg on ilma ajavööndita: meeldetuletus tuleb lugeja enda kella järgi ka siis, kui ta on mujal.
 */
const LOPP = '20271231';
const LINK = 'https://piibel.tagahoov.ee/#tana';

const kuupaevSobib = (s) => {
  const m = /^(\d{4})(\d\d)(\d\d)$/.exec(s ?? '');
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], m[2] - 1, +m[3]));
  return d.toISOString().slice(0, 10).replace(/-/g, '') === s;
};

/** iCalendari rida tohib olla kuni 75 baiti; jätk algab tühikuga. */
function murra(rida) {
  const read = [];
  let osa = '';
  let maht = 0;
  for (const c of rida) {
    const n = new TextEncoder().encode(c).length;
    if (maht + n > 74) {
      read.push(osa);
      osa = ' ';
      maht = 1;
    }
    osa += c;
    maht += n;
  }
  return [...read, osa].join('\r\n');
}

/** Tagastab kalendrifaili teksti või null, kui kellaaeg või kuupäev ei sobi. */
export function kalender(aeg, algus, nyyd = new Date()) {
  if (!/^([01]\d|2[0-3])[0-5]\d$/.test(aeg ?? '') || !kuupaevSobib(algus) || algus > LOPP) return null;
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Sela//Piibel aastaga//ET',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Piibel aastaga',
    'BEGIN:VEVENT',
    `UID:piibel-aastaga-${algus}-${aeg}@piibel.tagahoov.ee`,
    `DTSTAMP:${nyyd.toISOString().replace(/[-:]|\.\d+/g, '')}`,
    `DTSTART:${algus}T${aeg}00`,
    'DURATION:PT15M',
    `RRULE:FREQ=DAILY;UNTIL=${LOPP}T235959`,
    'SUMMARY:Loen Piiblit',
    `DESCRIPTION:Tänane lugemine Selas: ${LINK}`,
    `URL:${LINK}`,
    'TRANSP:TRANSPARENT',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'DESCRIPTION:Loen Piiblit',
    'TRIGGER:PT0M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].map(murra).join('\r\n');
}
