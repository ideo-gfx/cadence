/** The New Year home theme: on from 31 Dec 2026 until 11:59 PM IST on 1 Jan 2027, then it stops by itself.
 *  People can switch it off in the side nav; the choice is kept in this cookie. */
export const NEWYEAR_COOKIE = "cadence-newyear";
/** Set once the fireworks opening has been shown in this browser. */
export const NEWYEAR_SEEN_COOKIE = "cadence-newyear-seen";
const FROM = Date.parse("2026-12-30T18:30:00Z"); // 31 Dec 00:00 IST
const UNTIL = Date.parse("2027-01-01T18:29:00Z"); // 1 Jan 23:59 IST

export const newYearLive = (now = Date.now()) => now >= FROM && now < UNTIL;
