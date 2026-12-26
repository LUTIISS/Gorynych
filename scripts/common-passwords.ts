// Makes apps/server/src/common-passwords.bin: the most common passwords of ten letters and more, of which none is taken as the password of
// this app. By hand, and only when the list has changed: node scripts/common-passwords.ts
//
// They are from the hundred thousand most used ones that the National Cyber Security Centre of the United Kingdom has drawn from the leaks
// of "Have I Been Pwned", in the copy of SecLists (MIT, see THIRD-PARTY.md). Of each only the first five bytes of SHA-256 are kept, sorted.
// That is half as large, and nobody has to read what people call each other in there. The app asks nobody on the net about a password.
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const FROM = "https://raw.githubusercontent.com/danielmiessler/SecLists/master/Passwords/Common-Credentials/100k-most-used-passwords-NCSC.txt";
const TO = join(import.meta.dirname, "../apps/server/src/common-passwords.bin");
/** As SHORTEST in apps/server/src/password.rs. Shorter ones are not taken anyway. */
const SHORTEST = 10;

/** What people type on a Russian keyboard. The leaks have hardly any of it. */
const RUSSIAN = `
йцукенгшщз йцукенгшщзх йцукенгшщзхъ йцукенйцукен фывапролдж фывапролджэ ячсмитьбюё 1й2ц3у4к5е 1й2ц3у4к5е6н й1ц2у3к4е5 йфяцычувс йфяцычувскам
пароль1234 пароль12345 пароль123456 парольпароль мойпароль1 мойпароль123 привет1234 привет12345 приветпривет любовьлюбовь ятебялюблю
ялюблютебя люблютебя1 люблютебя123 солнышко12 солнышко123 наташанаташа горыныч123 горыныч2026 змейгорыныч змей горыныч москва2024 москва2025
москва2026 россия2024 россия2025 россия2026 спартак1922 qwerty1234йц зенитчемпион админадмин админ12345 администратор
`;

const answer = await fetch(FROM);
if (!answer.ok) throw new Error(`the list is not there: ${answer.status}`);
const all = `${await answer.text()}\n${RUSSIAN.trim().split(/\s+/).join("\n")}\nзмей горыныч`.split("\n");
const kept = new Set<string>();
for (const line of all) {
  const password = line.trim().normalize("NFKC").toLowerCase();
  // A letter that was lost on the way through some database is in nobody's password.
  if ([...password].length < SHORTEST || password.includes("�")) continue;
  kept.add(createHash("sha256").update(password).digest("hex").slice(0, 10));
}
writeFileSync(TO, Buffer.from([...kept].sort().join(""), "hex"));
console.log(`${kept.size} passwords, ${kept.size * 5} bytes`);
