// Affiliate roster to track, from "Coffee & Peppers Affiliate Rates - Affiliates.csv".
// Kept as raw CSV so the list can be updated by pasting a new export over it.
// Rows with a blank "Name (confirm)" are imported with their first coupon code as the
// name and flagged so the name can be confirmed later.

export const AFFILIATE_ROSTER_CSV = `Name (confirm),Coupon code(s),Customer discount,Affiliate commission
,peptidecompare,15%,10%
,ASH15,15%,10%
Kail Willette,kail,15%,15%
,jhelluin15,15%,10%
,diana,15%,15%
Earned Stensgar,earned,15%,15%
,tac,15%,10%
,kingarthur,15%,10%
Austin Geter,austin15,15%,15%
,permg,15%,10%
,krissie15,15%,10%
,mrdane,15%,10%
Socal Mcclain,socal,15%,10%
,ken,15%,10%
Sanoe Kalalau,sanoe,15%,10%
Bridgette Sullivan,bridgette,15%,15%
Glenn Workman,glenn15,15%,10%
Munchy Brown,Heymunchy,15%,15%
,cece,15%,10%
Mitsy Olsen,bitsy,15%,10%
Julie Ford,jules15,15%,10%
Winny Troconis,dalecontodo,15%,15%
Pickles Baril,pickles,15%,15%
Italia Cunningham,tally1,15%,10%
Chris Lane,coachchris,15%,15%
Andrew Coleman,andrewc,15%,15%
Bigdawg Ramsey,bigdawg,15%,0%
clokebrit,brit,15%,20%
,pepper,15%,20%
Sammy C,sammyc,15%,20%
Hunter Favela,"save101, save10",15%,10%
Vincent Greco,vinny,15%,10%
Scott Roberts,bluelinewellness,15%,10%
Kelly Ross,kross10,15%,10%
Shea Martinez,sheabug27,15%,10%
Marcus Noftle,identify,15%,10%
Seth Gwasdoff,seth10,15%,10%
Kelsey Reeves,kalesey,15%,10%
Shawn Gordy,shawn10,15%,10%
Kevin Madrigal,dbplifts,15%,10%
Heidi Toler,mtngrl,15%,10%
Nadine Lopez,nay10,15%,10%
Amanda Gillespie,amandafit,15%,10%
Allana Stone,lala,15%,10%
Raul Ortega,rue22,15%,10%
Ray Murphy,ray,15%,10%
Siddharth Suresh,speedysid,15%,10%
,evergladesfl,10%,10%
Hollie Wilson,hollie10,15%,10%
Sasha Roman,notmychops,15%,10%
George Raith,redefinegenetics,15%,10%
Timothy Titus,kingjesus,15%,15%
Elizabeth Mejía,lily,15%,10%
Kianna Kelly,kelly18,20%,10%
Brandi Brockmoller,brandi,15%,10%
Angie Baggs,zerochill,15%,15%
Miguel Nunez,tatacp,15%,10%
Isaí Cruz,zay,15%,10%`;

// Minimal CSV line parser that handles quoted fields containing commas.
const splitCsvLine = (line) => {
  const fields = [];
  let current = '';
  let inQuotes = false;
  for (const ch of line) {
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      fields.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current);
  return fields.map((f) => f.trim());
};

const parsePercent = (value) => {
  const n = Number(String(value || '').replace('%', '').trim());
  return Number.isFinite(n) ? n : 0;
};

export const parseAffiliateRoster = (csvText = AFFILIATE_ROSTER_CSV) => {
  const lines = csvText.split(/\r?\n/).filter((line) => line.trim());
  const [, ...rows] = lines; // skip header
  return rows.map((line) => {
    const [name, codesRaw, customerDiscount, commission] = splitCsvLine(line);
    const codes = codesRaw
      .split(',')
      .map((c) => c.trim().toLowerCase())
      .filter(Boolean);
    return {
      name: name || '',
      codes,
      customerDiscount: parsePercent(customerDiscount),
      commissionRate: parsePercent(commission),
    };
  }).filter((row) => row.codes.length > 0);
};
