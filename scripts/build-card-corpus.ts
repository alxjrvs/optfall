#!/usr/bin/env bun
/**
 * Regenerates the committed card corpus at `data/cards/`.
 *
 * `docs/ROADMAP.md` Phase 2 makes the card layer the product, and one
 * operational rule is the thing the project lives or dies by: **sync, never
 * curate.** Card data comes from the actively-maintained upstream on a
 * scheduled pull, pinned by commit, with fixes contributed upstream rather
 * than forked — the single most important operational rule this build has.
 * This script is that pull. It fetches one file from one upstream repository
 * at one immutable commit, drops the fields the product does not serve, and
 * writes the result as committed JSON — which `docs/DATA-TERMS.md`, "What we
 * warrant", calls "simultaneously the storage layer, the public API, the
 * backup and the audit trail".
 *
 * It is a sibling of `scripts/build-rules-corpus.ts` and deliberately shares
 * its guarantees, because those guarantees are what make a dataset citable.
 *
 * WHY THE COMMIT SHA IS THE PIN. `main` is not a version. Fetching
 * `raw.githubusercontent.com/…/main/…` records nothing about *which* main, so
 * two people running this on the same afternoon can get different bytes and
 * neither file can say so. This script asks the GitHub API which commit last
 * touched the path, fetches the raw file **at that commit**, and records the
 * sha. `--ref` reproduces any earlier corpus exactly. That is the difference
 * between "synced from upstream" and "synced from upstream commit
 * 7a4822f…", and only the second one is a claim anybody can check.
 *
 * WHY THERE IS NO TIMESTAMP IN THE OUTPUT. Two runs against the same upstream
 * commit must produce byte-identical files, so that a non-empty diff means *the
 * cards changed* rather than *the tool ran again*. There is no `generatedAt`,
 * no hostname and no tool version anywhere below. The one date recorded —
 * {@link CorpusSource.committedAt} — is the upstream commit's own date, which
 * is a property of the commit rather than of our run, so it is stable under
 * regeneration and still answers "how fresh is this?" for
 * `docs/DATA-TERMS.md`'s warranty that every surface shows when its data was
 * last confirmed.
 *
 * WHY THE FILES ARE PRETTY-PRINTED. Cards are errata'd, banned, unbanned and
 * retired to Living Legend, and when that happens **the diff is the changelog**.
 * A line-oriented diff answers "which cards changed, and in which field"; a
 * single 6 MB line answers nothing. The compression a minified file would buy
 * is the web server's job, not the repository's.
 *
 * WHY UPSTREAM ORDER IS PRESERVED VERBATIM. Cards arrive sorted by name and
 * printings arrive in upstream's own order, which carries information we would
 * destroy by re-sorting — and re-sorting 5,316 records once would produce a
 * diff that looks like a total rewrite. Determinism does not require *our*
 * order, only *an* order that is a function of the retrieved bytes, and
 * upstream's is exactly that.
 *
 * ~~WHY TWO FILES.~~ **ONE FILE.** This wrote `cards-search.json` as well — the
 * subset a search index needs, a third of the size, "so a third-party consumer
 * who wants every card, its stats and its legality does not have to download
 * 16,502 printings to get it".
 *
 * That consumer never existed, and the file was not reachable by one. Nothing
 * in the repository read it, `ssg/build.ts` did not copy `data/` into `dist/`,
 * and the site's `public/` holds fonts and symbols only — so the 4 MB was
 * available exclusively to somebody who had already cloned the repository, and
 * therefore already had the 18 MB file it was meant to spare them.
 *
 * The argument was sound and the delivery was missing, which is the only reason
 * it went. If a published data product is wanted, it is a good design: build it
 * again, serve it from the site or a release, and say where it came from and
 * what may be done with it — the upstream commit this script records is the
 * provenance half, and `docs/DATA-TERMS.md` carries the terms half for
 * everything Optfall publishes. (That clause named a per-upstream
 * source-verification document, retired 2026-09-01; it is in the git history.)
 * A file nobody can fetch is not a smaller download, it is a bigger repository.
 *
 * WHAT IS DELIBERATELY NOT HERE. No slug, no permalink, no derived legality
 * verdict, no reworded text. Addressing belongs to the site (`apps/site/src/lib`
 * derives `/cr/…` from the rules corpus the same way), and a corpus that
 * invents fields is a corpus that has to re-verify them on every sync.
 *
 * USAGE
 *
 *   bun run corpus:cards                     # fetch the newest upstream commit and write
 *   bun run corpus:cards -- --check          # regenerate and fail on any drift; writes nothing
 *   bun run corpus:cards -- --ref <sha>      # pin to a specific upstream commit
 *   bun run corpus:cards -- --source f.json  # use a local copy (requires --ref)
 *   bun run corpus:cards -- --ref <pin> --released-from <sha>  # graft released printings — see above
 *   bun run corpus:cards -- --out-dir dir    # write somewhere other than data/cards
 *   bun run corpus:cards -- --allow-warnings
 *
 * A run that produces warnings does **not** write by default, and the warning
 * that matters is `unknown-field`: upstream added something this script does
 * not know about, so the trim is silently discarding data nobody decided to
 * discard. That is the one failure mode a trimming script must not have, so it
 * is loud. `--allow-warnings` exists for the case where a human has read the
 * list and decided the new field is not wanted.
 *
 * A CARD WITH NO PRINTING IS LEFT OUT, BY NAME. Upstream commit `01fc934` —
 * the Usurp the Shadow Throne branch — carries three `Rise to the Challenge`
 * records, one per pitch, with full rules text and an empty `printings` array:
 * no set, no collector number, no image. Every card URL is
 * `/card/<set>/<number>/<slug>`, so a card that was never printed has no
 * address, and `cards.ts` throws on one rather than drop it silently — that
 * throw is right and stays. The record is not ours to repair, and it is not
 * ours to hide either, so the trade made here is the visible one: the card is
 * withheld from `cards`, listed in the envelope's `unprinted` array with its
 * `unique_id`, name and pitch, and printed on every run. When upstream adds
 * the printings, the next sync moves the card from one array to the other and
 * the diff says so.
 *
 * It did: upstream 74f8b5f printed all three as IAR050–IAR052, so `unprinted`
 * is empty today. The mechanism stays for the next printless record.
 *
 * RELEASED PRINTINGS FROM A SPOILER BRANCH (`--released-from`). Upstream does
 * not always land a released product on the branch this corpus pins. On
 * 2026-11-30 Mastery Pack Assassin had been on shelves since 2026-11-14 while
 * 98 of its cards existed only on `outbreak` — a branch that also carries the
 * unreleased Outbreak set, so pinning it outright would publish spoilers as
 * cards. `build-spoilers.ts` meanwhile counted MPA as released and dropped it,
 * so the set was on neither page. Jrvs's ruling, the same day: released cards
 * come from whichever branch carries them, unreleased ones stay spoilers, and
 * nothing vanishes — it migrates.
 *
 * So `--released-from <sha>` names a second upstream commit, one whose history
 * CONTAINS the pin, and grafts onto the pinned corpus every printing there that
 *
 *   1. the pinned commit does not have (by printing `unique_id`), and
 *   2. is in a set edition that the SAME commit's `set.json` dates on or before
 *      that commit — the predicate `build-spoilers.ts` uses, inverted, so a
 *      card is on exactly one of the two pages.
 *
 * An undated set edition is never grafted. That is not a claim that it is
 * unreleased — `FAB` promos have no date and plenty are in the corpus — only
 * that this script cannot tell, and the pinned branch, not the graft, is where
 * an undated printing has to come from.
 *
 * A card the pin already has keeps the PIN's record, card fields and all, and
 * gains the grafted printings after its own. A card new to the corpus takes
 * the newer commit's record with only its grafted printings. Order is the
 * newer commit's, which is upstream's name order, as the pin's is. Every pinned
 * card and printing must still exist at the newer commit, or the run throws:
 * that is how a graft from a branch that does not contain the pin is refused.
 *
 * Provenance is the envelope's `released` block — the newer commit, its raw
 * URLs, the sha-256 of both files and which sets were grafted — or `null` when
 * nothing was. `source` stays the pin, because that is still where every card
 * field and every other printing came from.
 */

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Format of the envelope and of the trimmed records.
 *
 * Bumped when the *shape* changes — a field dropped, added or renamed — so a
 * consumer can refuse a file it does not understand instead of silently reading
 * a field that moved.
 *
 * 3: the envelope gained `unprinted` — see the header.
 * 4: the envelope gained `released` — see the header.
 */
const SCHEMA_VERSION = 4;

/** Where the committed corpus lives, relative to the repository root. */
const CORPUS_DIRECTORY = "data/cards";

/** The corpus: everything a card page renders. The only file this writes. */
const FULL_FILE = "cards.json";

/**
 * The actively-maintained upstream — the card layer `docs/ROADMAP.md` Phase 2
 * built. One repository, one file, one commit — a fork is what this project
 * has promised not to do: contribute upstream, never fork.
 */
const UPSTREAM_REPOSITORY = "the-fab-cube/flesh-and-blood-cards";
const UPSTREAM_PATH = "json/english/card.json";

/** Upstream's set list, read only to date a `--released-from` graft. */
const UPSTREAM_SET_PATH = "json/english/set.json";

/**
 * The repository root, derived from this file rather than from the cwd, so the
 * corpus lands in the same place no matter where the script is invoked from.
 */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * The rights notice carried by the corpus.
 *
 * `docs/DISCLAIMER.md`, "Required of us", and `docs/DATA-TERMS.md`: card names
 * and card text are Legend Story Studios' property, displayed under their
 * third-party application policy, and **never relicensed by us**. What Optfall
 * openly licenses is its structural work — the selection, the pinning, the
 * envelope. A bulk export that travels without this line is an export that
 * invites the one thing the permission envelope forbids, so it is a field in
 * the data rather than a paragraph in a README nobody ships alongside it.
 *
 * It is a constant, so it costs the diff nothing.
 */
const RIGHTS =
  "Card names, card text and card images are the property of Legend Story Studios. " +
  "Optfall is in no way affiliated with Legend Story Studios. This dataset displays that " +
  "content under LSS's third-party application policy and does not relicense it. Only " +
  "Optfall's structural work over the dataset — the field selection, the upstream pin and " +
  "this envelope — is openly licensed. The upstream compilation is " +
  `https://github.com/${UPSTREAM_REPOSITORY}, which publishes no licence of its own.`;

/* -------------------------------------------------------------------------- */
/* The trim                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Upstream card fields this corpus does **not** carry, each with the reason.
 *
 * Printed on every run and asserted against the retrieved file, so a dropped
 * field is a decision on the record rather than an absence somebody has to
 * notice. `docs/DATA-TERMS.md` is explicit that being right is the entire
 * product; quietly losing a field is the cheapest way to stop being right.
 */
const DROPPED_CARD_FIELDS: Readonly<Record<string, string>> = {
  functional_text_plain:
    "the same text as functional_text with the ** emphasis markers removed; the marked-up form is the superset, and cards-search.json carries the plain form verbatim for the lede",
  cards_referenced_by:
    "the exact inverse of referenced_cards, verified across all 5,196 upstream cards at 01fc934; the site derives it in one pass, exactly as apps/site/src/lib/rules.ts derives children from parentId",
};

/** Upstream printing fields this corpus does **not** carry, each with the reason. */
const DROPPED_PRINTING_FIELDS: Readonly<Record<string, string>> = {
  set_printing_unique_id:
    "an opaque join key into an upstream table this corpus does not ship; (set_id, id, edition) identifies the same grouping in fields we do carry",
  flavor_text_plain:
    "the same text as flavor_text with the ** emphasis markers removed; differs on 2 of 17,735 printings",
};

/**
 * Card fields carried into `cards.json`, in written order.
 *
 * Names are upstream's, verbatim and snake_case, while the envelope around them
 * is ours and camelCase. That inconsistency is deliberate and it is the honest
 * one: a renamed field is a curation step that has to be re-verified every time
 * upstream's schema moves, and a reader who wants to check us against the source
 * can diff the two files field for field. The envelope is ours, so it reads like
 * the rest of the repository.
 */
const CARD_FIELDS = [
  "unique_id",
  "name",
  "color",
  "pitch",
  "cost",
  "power",
  "defense",
  "health",
  "intelligence",
  "arcane",
  "types",
  "traits",
  "card_keywords",
  "abilities_and_effects",
  "ability_and_effect_keywords",
  "granted_keywords",
  "removed_keywords",
  "interacts_with_keywords",
  "functional_text",
  "type_text",
  "played_horizontally",
  "referenced_cards",
] as const;

/** Printing fields carried into `cards.json`, in written order. */
const PRINTING_FIELDS = [
  "unique_id",
  "id",
  "set_id",
  "edition",
  "foiling",
  "rarity",
  "expansion_slot",
  "artists",
  "art_variations",
  "flavor_text",
  "image_url",
  "image_rotation_degrees",
  "double_sided_card_info",
  "tcgplayer_product_id",
  "tcgplayer_url",
] as const;

/**
 * Every per-format legality boolean, in upstream's order.
 *
 * All of them are carried into **both** files. Upstream computes per-format
 * legality already, so the first release answers "is this legal" without any
 * of our own legality work — which is what let `docs/ROADMAP.md` put Phase 2
 * ahead of Phase 3. This is that answer, so it is the last thing to trim.
 *
 * ── A TRAP, MEASURED RATHER THAN ASSUMED ───────────────────────────────────
 *
 * `*_legal` and `*_banned` are **not** complements upstream, and reading the
 * first one alone is how a card database ships wrong verdicts. In this commit:
 *
 *   cc_legal && cc_banned          44   (every cc_banned card is also cc_legal)
 *   cc_legal && cc_living_legend   54
 *   cc_banned && !cc_legal          0
 *   blitz_legal && blitz_banned    45
 *   ll_legal && ll_banned           5
 *   ll_restricted && ll_legal      20
 *
 * So `cc_legal` means "in the Classic Constructed card pool", not "you may play
 * it": a consumer that renders `cc_legal` as a Legal pill marks all 44 banned
 * cards legal. `README.md` names the commercially-backed alternative shipping
 * "incorrect banned flags on legal cards" as the reason this project exists,
 * and this is the exact shape of that bug. A verdict is
 * `legal && !banned && !suspended && !living_legend`, computed by the consumer;
 * this corpus mirrors upstream's flags and does not pre-chew them, because a
 * derived verdict is a field that has to be re-verified on every sync.
 */
const LEGALITY_FLAGS = [
  "blitz_legal",
  "cc_legal",
  "commoner_legal",
  "ll_legal",
  "silver_age_legal",
  "blitz_living_legend",
  "cc_living_legend",
  "blitz_banned",
  "cc_banned",
  "commoner_banned",
  "ll_banned",
  "silver_age_banned",
  "upf_banned",
  "blitz_suspended",
  "cc_suspended",
  "commoner_suspended",
  "ll_restricted",
] as const;

/**
 * Dates on which a legality flag started applying, present only on the cards it
 * applies to.
 *
 * These are the most valuable fields in the file relative to their size — 7 KB
 * that are the only machine-readable seed anywhere for `docs/ROADMAP.md` Phase
 * 3, "legality that remembers". Trimming them to save bytes would have cut
 * the one thing no other card database carries.
 */
const LEGALITY_START_FIELDS = [
  "blitz_banned_start",
  "cc_banned_start",
  "commoner_banned_start",
  "ll_banned_start",
  "silver_age_banned_start",
  "upf_banned_start",
  "blitz_living_legend_start",
  "cc_living_legend_start",
  "ll_restricted_start",
] as const;

/**
 * Restriction that applies to a whole card cycle rather than one card.
 *
 * Separate from {@link LEGALITY_FLAGS} because upstream writes it only on the
 * 20 cards it applies to, so counting it beside flags that are on every card
 * would compare two different things.
 */
const LEGALITY_EXTRA_FLAGS = ["ll_restricted_affects_full_cycle"] as const;

/**
 * The complete boolean vocabulary of `cards-search.json`'s `flags`, published
 * in the envelope as `legalityFlags` so the compact encoding is legible without
 * this file.
 */
const SEARCH_FLAG_FIELDS = [
  ...LEGALITY_FLAGS,
  ...LEGALITY_EXTRA_FLAGS,
] as const;

/* -------------------------------------------------------------------------- */
/* The committed shape                                                         */
/* -------------------------------------------------------------------------- */

/** One face of a double-faced printing. */
interface DoubleSidedFace {
  readonly other_face_unique_id: string;
  readonly is_front: boolean;
  readonly is_DFC: boolean;
}

/** A printing as committed — {@link PRINTING_FIELDS}, in that order. */
interface CorpusPrinting {
  readonly unique_id: string;
  readonly id: string;
  readonly set_id: string;
  readonly edition: string;
  readonly foiling: string;
  readonly rarity: string;
  readonly expansion_slot: boolean;
  readonly artists: readonly string[];
  readonly art_variations: readonly string[];
  readonly flavor_text: string;
  /**
   * `null` on the four SUP token printings — `Confidence` SUP239, `Might`
   * SUP240, `Toughness` SUP241 and `Vigor` SUP242 — which upstream carries with
   * no published face. Kept as `null` rather than coerced to `""`, because
   * "there is no image" and "the image is the empty string" are different
   * claims and only one of them is true.
   */
  readonly image_url: string | null;
  readonly image_rotation_degrees: number;
  readonly double_sided_card_info?: readonly DoubleSidedFace[];
  /**
   * TCGplayer's identifier for this printing, and the storefront URL built from
   * it. Both are upstream's, carried verbatim.
   *
   * OPTIONAL BECAUSE UPSTREAM OMITS THE KEYS, rather than publishing them as
   * `null` or `""`. 1,435 of 17,735 printings have neither, concentrated in
   * promotional and organised-play sets — WIN, SBL, SBA, SLY, SGB and the
   * armory sets carry none at all. Omitting them here mirrors that exactly, so
   * a reader can tell "upstream published no product" from "we dropped it",
   * which is the same distinction `image_url`'s `null` is protecting one field
   * up.
   *
   * THE URL IS CARRIED RATHER THAN DERIVED, even though it is a function of the
   * id. It encodes the foiling — `?Language=English&Printing=Rainbow+Foil` —
   * and rebuilding that would mean maintaining our own foiling-code table and
   * re-verifying it every time upstream moves. A derived link is a claim we
   * manufactured; a carried one is a claim we can diff against the source.
   *
   * These were in `DROPPED_PRINTING_FIELDS` until the permission question they
   * were dropped over was answered — see `docs/COMPLIANCE.md` §2.
   */
  readonly tcgplayer_product_id?: string;
  readonly tcgplayer_url?: string;
}

/** Per-format legality, flags then start dates. Keys are upstream's. */
type CorpusLegality = Readonly<Record<string, boolean | string>>;

/** A card as committed — {@link CARD_FIELDS}, then legality, then printings. */
interface CorpusCard {
  readonly unique_id: string;
  readonly name: string;
  readonly color: string;
  readonly pitch: string;
  readonly cost: string;
  readonly power: string;
  readonly defense: string;
  readonly health: string;
  readonly intelligence: string;
  readonly arcane: string;
  readonly types: readonly string[];
  readonly traits: readonly string[];
  readonly card_keywords: readonly string[];
  readonly abilities_and_effects: readonly string[];
  readonly ability_and_effect_keywords: readonly string[];
  readonly granted_keywords: readonly string[];
  readonly removed_keywords: readonly string[];
  readonly interacts_with_keywords: readonly string[];
  readonly functional_text: string;
  readonly type_text: string;
  readonly played_horizontally: boolean;
  readonly referenced_cards: readonly string[];
  readonly legality: CorpusLegality;
  readonly printings: readonly CorpusPrinting[];
}

/** Provenance of the exact bytes this corpus was built from. */
interface CorpusSource {
  /** `the-fab-cube/flesh-and-blood-cards`. */
  readonly repository: string;
  /** Path within that repository. */
  readonly path: string;
  /**
   * The upstream commit this corpus was built from — the pin.
   *
   * Pinned by commit, as `docs/DATA-TERMS.md` describes the upstream being
   * consumed. Re-run with `--ref <commit>`
   * and the output is byte-identical, forever, regardless of what upstream has
   * done since.
   */
  readonly commit: string;
  /** That commit's own date, ISO 8601. A property of the commit, not of this run. */
  readonly committedAt: string;
  /** The immutable raw URL the bytes came from. */
  readonly url: string;
  /** Size of the retrieved file in bytes. */
  readonly bytes: number;
  /**
   * SHA-256 of the retrieved file, lowercase hex. Re-download `url`, hash it,
   * and compare: that is how a reader verifies this corpus against the source
   * without trusting us.
   */
  readonly sha256: string;
}

/** Counts that make the file self-checking. Every one is derived from the data. */
interface CorpusCounts {
  readonly cards: number;
  readonly printings: number;
  /** Distinct card names — lower than `cards`, because pitch variants share one. */
  readonly names: number;
  /** Distinct `set_id`s across every printing. */
  readonly sets: number;
  /** How many cards carry each legality flag, keyed by {@link LEGALITY_FLAGS}. */
  readonly legality: Readonly<Record<string, number>>;
}

/** The envelope both committed files share. */
interface CorpusEnvelope {
  readonly schemaVersion: number;
  readonly source: CorpusSource;
  readonly rights: string;
  /**
   * Every legality flag in this dataset's vocabulary, in order.
   *
   * `cards.json` writes each one explicitly on every card; `cards-search.json`
   * lists only the true ones. Publishing the vocabulary is what makes the second
   * encoding readable on its own — absence means false, and this is the list
   * absence is measured against.
   */
  readonly legalityFlags: readonly string[];
  readonly counts: CorpusCounts;
  /**
   * Upstream cards withheld from `cards` because they publish no printing.
   * Not counted in {@link CorpusCounts}, which describes `cards` alone.
   */
  readonly unprinted: readonly UnprintedCard[];
  /**
   * Released printings grafted from a newer upstream commit, or `null` when
   * none were — `--released-from` in the header.
   */
  readonly released: ReleasedGraft | null;
}

/** Provenance of a `--released-from` graft. */
interface ReleasedGraft {
  readonly commit: string;
  readonly committedAt: string;
  readonly url: string;
  readonly sha256: string;
  readonly setsUrl: string;
  readonly setsSha256: string;
  /** Distinct `set_id`s of the grafted printings, sorted. */
  readonly sets: readonly string[];
  /** Cards new to the corpus, and printings added in all. */
  readonly cards: number;
  readonly printings: number;
}

/** Enough of a withheld card to find it upstream and to tell its pitches apart. */
interface UnprintedCard {
  readonly unique_id: string;
  readonly name: string;
  readonly pitch: string;
}

interface CardCorpus extends CorpusEnvelope {
  readonly cards: readonly CorpusCard[];
}

/** Something the retrieved file did that this script did not act on. */
interface Warning {
  readonly kind: "unknown-field" | "duplicate-id";
  readonly detail: string;
}

/* -------------------------------------------------------------------------- */
/* Reading the upstream record                                                 */
/* -------------------------------------------------------------------------- */

type JsonRecord = Record<string, unknown>;

function describe(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "an array";
  return `a ${typeof value}`;
}

/**
 * Readers that throw rather than coerce.
 *
 * A card whose `name` is not a string is upstream breaking its own schema, and
 * the honest response is a crash naming the card — not a corpus with the string
 * `"undefined"` in it. `LLM_STATEMENT.md`: "the parsers are deterministic code
 * whose output diffs cleanly and **fails loudly**."
 */
function text(record: JsonRecord, key: string, where: string): string {
  const value = record[key];
  if (typeof value === "string") return value;
  throw new Error(
    `${where}: expected a string at "${key}", found ${describe(value)}`,
  );
}

/**
 * A string that upstream is allowed to publish as `null`.
 *
 * Used in exactly one place — a printing's `image_url` — so the accommodation
 * names the field it was made for rather than loosening every reader. If a
 * second field starts arriving null, {@link text} throws and somebody decides
 * about it, which is the behaviour that caught this one.
 */
function nullableText(
  record: JsonRecord,
  key: string,
  where: string,
): string | null {
  if (record[key] === null) return null;
  return text(record, key, where);
}

/**
 * A string upstream is allowed to leave out entirely.
 *
 * Distinct from {@link nullableText}, and the distinction is upstream's rather
 * than ours: `image_url` is always present and sometimes `null`, while the
 * TCGplayer fields are simply absent on printings that have no product. A key
 * that IS present still has to be a string, so a field that starts arriving as
 * a number or a null fails the build instead of being waved through.
 */
function optionalText(
  record: JsonRecord,
  key: string,
  where: string,
): string | undefined {
  if (!(key in record)) return undefined;
  return text(record, key, where);
}

/**
 * `tcgplayer_url`, checked at the boundary rather than trusted.
 *
 * THE ONLY UPSTREAM STRING THAT BECOMES AN `href`. Card images are ingested to
 * our own host, so `image_url` never reaches markup; this value does, on 15,166
 * rows. That makes this the one field where a vandalised or compromised sync of
 * a community repository — which publishes no licence, has no release process
 * and is pinned here precisely because it can change under us — turns into
 * script execution on every card page, via a `javascript:` or `data:` value that
 * is a perfectly valid string.
 *
 * So it is rejected here, where `text()`'s throwing already lives, rather than
 * noticed later by a test over the pinned corpus. A refusal at the boundary
 * fails the sync that introduced it and names the printing; a downstream
 * assertion only fails once the bad value is already committed.
 *
 * The origin is pinned, not merely the scheme: every one of the 15,166 URLs
 * upstream publishes today is on this exact host, so anything else is a change
 * worth a human rather than a value worth carrying.
 */
function storefrontUrl(
  printing: JsonRecord,
  where: string,
): string | undefined {
  const value = optionalText(printing, "tcgplayer_url", where);
  if (value === undefined) return undefined;

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(
      `${where}: expected an absolute URL at "tcgplayer_url", found ${describe(value)}`,
    );
  }
  if (parsed.origin !== STOREFRONT_ORIGIN) {
    throw new Error(
      `${where}: expected "tcgplayer_url" on ${STOREFRONT_ORIGIN}, found ${parsed.origin}`,
    );
  }
  return value;
}

/** The only origin a carried storefront link may point at. */
const STOREFRONT_ORIGIN = "https://www.tcgplayer.com";

function flag(record: JsonRecord, key: string, where: string): boolean {
  const value = record[key];
  if (typeof value === "boolean") return value;
  throw new Error(
    `${where}: expected a boolean at "${key}", found ${describe(value)}`,
  );
}

function count(record: JsonRecord, key: string, where: string): number {
  const value = record[key];
  if (typeof value === "number") return value;
  throw new Error(
    `${where}: expected a number at "${key}", found ${describe(value)}`,
  );
}

function list(
  record: JsonRecord,
  key: string,
  where: string,
): readonly string[] {
  const value = record[key];
  if (!Array.isArray(value)) {
    throw new Error(
      `${where}: expected an array at "${key}", found ${describe(value)}`,
    );
  }
  return value.map((entry, index) => {
    if (typeof entry === "string") return entry;
    throw new Error(
      `${where}: expected a string at "${key}[${String(index)}]", found ${describe(entry)}`,
    );
  });
}

function records(
  record: JsonRecord,
  key: string,
  where: string,
): readonly JsonRecord[] {
  const value = record[key];
  if (!Array.isArray(value)) {
    throw new Error(
      `${where}: expected an array at "${key}", found ${describe(value)}`,
    );
  }
  return value.map((entry, index) => {
    if (typeof entry === "object" && entry !== null && !Array.isArray(entry)) {
      return entry as JsonRecord;
    }
    throw new Error(
      `${where}: expected an object at "${key}[${String(index)}]", found ${describe(entry)}`,
    );
  });
}

/* -------------------------------------------------------------------------- */
/* The transform                                                               */
/* -------------------------------------------------------------------------- */

/**
 * Legality, assembled from the flags that are always present and the start
 * dates that are present only where they apply.
 *
 * `exactOptionalPropertyTypes` is why the dates are added conditionally rather
 * than written as `undefined`: an absent start date and a null one say different
 * things, and `JSON.stringify` erases the difference by dropping `undefined`
 * silently. Adding the key only when upstream has it keeps the file's shape a
 * statement about the card.
 */
function toLegality(card: JsonRecord, where: string): CorpusLegality {
  const legality: Record<string, boolean | string> = {};
  for (const field of LEGALITY_FLAGS)
    legality[field] = flag(card, field, where);
  for (const field of LEGALITY_EXTRA_FLAGS) {
    if (field in card) legality[field] = flag(card, field, where);
  }
  for (const field of LEGALITY_START_FIELDS) {
    if (field in card) legality[field] = text(card, field, where);
  }
  return legality;
}

function toFace(face: JsonRecord, where: string): DoubleSidedFace {
  return {
    other_face_unique_id: text(face, "other_face_unique_id", where),
    is_front: flag(face, "is_front", where),
    is_DFC: flag(face, "is_DFC", where),
  };
}

/**
 * Copy one printing into the committed shape, field by field.
 *
 * Explicit rather than a pass-through, for the reason
 * `scripts/build-rules-corpus.ts` gives about sections: the committed file's key
 * order is a decision made here, so a change upstream cannot silently reorder
 * 17,735 records and produce a diff that looks like a data change.
 */
function toCorpusPrinting(printing: JsonRecord, where: string): CorpusPrinting {
  const faces =
    "double_sided_card_info" in printing
      ? records(printing, "double_sided_card_info", where).map((face) =>
          toFace(face, where),
        )
      : undefined;

  const productId = optionalText(printing, "tcgplayer_product_id", where);
  const productUrl = storefrontUrl(printing, where);

  const copy: CorpusPrinting = {
    unique_id: text(printing, "unique_id", where),
    id: text(printing, "id", where),
    set_id: text(printing, "set_id", where),
    edition: text(printing, "edition", where),
    foiling: text(printing, "foiling", where),
    rarity: text(printing, "rarity", where),
    expansion_slot: flag(printing, "expansion_slot", where),
    artists: list(printing, "artists", where),
    art_variations: list(printing, "art_variations", where),
    flavor_text: text(printing, "flavor_text", where),
    image_url: nullableText(printing, "image_url", where),
    image_rotation_degrees: count(printing, "image_rotation_degrees", where),
    ...(faces === undefined ? {} : { double_sided_card_info: faces }),
    ...(productId === undefined ? {} : { tcgplayer_product_id: productId }),
    ...(productUrl === undefined ? {} : { tcgplayer_url: productUrl }),
  };
  return copy;
}

/** Copy one card into the committed shape, field by field. */
function toCorpusCard(card: JsonRecord, where: string): CorpusCard {
  const copy: CorpusCard = {
    unique_id: text(card, "unique_id", where),
    name: text(card, "name", where),
    color: text(card, "color", where),
    pitch: text(card, "pitch", where),
    cost: text(card, "cost", where),
    power: text(card, "power", where),
    defense: text(card, "defense", where),
    health: text(card, "health", where),
    intelligence: text(card, "intelligence", where),
    arcane: text(card, "arcane", where),
    types: list(card, "types", where),
    traits: list(card, "traits", where),
    card_keywords: list(card, "card_keywords", where),
    abilities_and_effects: list(card, "abilities_and_effects", where),
    ability_and_effect_keywords: list(
      card,
      "ability_and_effect_keywords",
      where,
    ),
    granted_keywords: list(card, "granted_keywords", where),
    removed_keywords: list(card, "removed_keywords", where),
    interacts_with_keywords: list(card, "interacts_with_keywords", where),
    functional_text: text(card, "functional_text", where),
    type_text: text(card, "type_text", where),
    played_horizontally: flag(card, "played_horizontally", where),
    // Present on 1,530 of 5,196 cards upstream; written as `[]` on the rest so
    // every record has the same shape and a consumer never has to test for the
    // key. The inverse relation is not written at all — see DROPPED_CARD_FIELDS.
    referenced_cards:
      "referenced_cards" in card ? list(card, "referenced_cards", where) : [],
    legality: toLegality(card, where),
    printings: records(card, "printings", where).map((printing) =>
      toCorpusPrinting(printing, `${where} printing`),
    ),
  };
  return copy;
}

/* -------------------------------------------------------------------------- */
/* Counting, and catching what the trim did not account for                     */
/* -------------------------------------------------------------------------- */

const KNOWN_CARD_FIELDS: ReadonlySet<string> = new Set<string>([
  ...CARD_FIELDS,
  ...LEGALITY_FLAGS,
  ...LEGALITY_EXTRA_FLAGS,
  ...LEGALITY_START_FIELDS,
  "functional_text_plain",
  "printings",
  ...Object.keys(DROPPED_CARD_FIELDS),
]);

const KNOWN_PRINTING_FIELDS: ReadonlySet<string> = new Set<string>([
  ...PRINTING_FIELDS,
  ...Object.keys(DROPPED_PRINTING_FIELDS),
]);

/**
 * Every upstream key this script has no opinion about.
 *
 * The whole risk of a trimming script is that it drops something nobody decided
 * to drop, and that failure is invisible in the output by definition — the field
 * simply is not there. So an unknown key is a warning that blocks the write. A
 * new upstream field arrives as a build failure naming it, which is the only
 * moment at which somebody can actually make the decision.
 */
function unknownFields(cards: readonly JsonRecord[]): readonly Warning[] {
  const cardKeys = new Map<string, string>();
  const printingKeys = new Map<string, string>();

  for (const card of cards) {
    const name = typeof card["name"] === "string" ? card["name"] : "(unnamed)";
    for (const key of Object.keys(card)) {
      if (!KNOWN_CARD_FIELDS.has(key) && !cardKeys.has(key))
        cardKeys.set(key, name);
    }
    const printings = card["printings"];
    if (!Array.isArray(printings)) continue;
    for (const printing of printings) {
      if (typeof printing !== "object" || printing === null) continue;
      for (const key of Object.keys(printing as JsonRecord)) {
        if (!KNOWN_PRINTING_FIELDS.has(key) && !printingKeys.has(key)) {
          printingKeys.set(key, name);
        }
      }
    }
  }

  const warnings: Warning[] = [];
  for (const [key, name] of cardKeys) {
    warnings.push({
      kind: "unknown-field",
      detail: `card field "${key}" (first seen on ${name}) is new upstream — decide whether to carry or drop it`,
    });
  }
  for (const [key, name] of printingKeys) {
    warnings.push({
      kind: "unknown-field",
      detail: `printing field "${key}" (first seen on ${name}) is new upstream — decide whether to carry or drop it`,
    });
  }
  return warnings;
}

/** Identifiers must be unique: they are what the site addresses records by. */
function duplicateIds(cards: readonly CorpusCard[]): readonly Warning[] {
  const warnings: Warning[] = [];
  const cardIds = new Set<string>();
  const printingIds = new Set<string>();
  for (const card of cards) {
    if (cardIds.has(card.unique_id)) {
      warnings.push({
        kind: "duplicate-id",
        detail: `two cards share unique_id ${card.unique_id} (${card.name})`,
      });
    }
    cardIds.add(card.unique_id);
    for (const printing of card.printings) {
      if (printingIds.has(printing.unique_id)) {
        warnings.push({
          kind: "duplicate-id",
          detail: `two printings share unique_id ${printing.unique_id} (${card.name} ${printing.id})`,
        });
      }
      printingIds.add(printing.unique_id);
    }
  }
  return warnings;
}

function countCorpus(cards: readonly CorpusCard[]): CorpusCounts {
  const names = new Set<string>();
  const sets = new Set<string>();
  let printings = 0;
  const legality: Record<string, number> = {};
  for (const field of LEGALITY_FLAGS) legality[field] = 0;

  for (const card of cards) {
    names.add(card.name);
    printings += card.printings.length;
    for (const printing of card.printings) sets.add(printing.set_id);
    for (const field of LEGALITY_FLAGS) {
      if (card.legality[field] === true)
        legality[field] = (legality[field] ?? 0) + 1;
    }
  }

  return {
    cards: cards.length,
    printings,
    names: names.size,
    sets: sets.size,
    legality,
  };
}

/* -------------------------------------------------------------------------- */
/* Retrieval                                                                    */
/* -------------------------------------------------------------------------- */

interface UpstreamCommit {
  readonly sha: string;
  readonly committedAt: string;
}

/**
 * Ask GitHub for a commit — the newest one touching the path, or a named one.
 *
 * `GITHUB_TOKEN` is used when present, purely for the rate limit on a scheduled
 * job. It is read into a header and never written to the corpus, never logged
 * and never echoed.
 */
async function resolveCommit(ref: string | undefined): Promise<UpstreamCommit> {
  const base = `https://api.github.com/repos/${UPSTREAM_REPOSITORY}/commits`;
  const url =
    ref === undefined
      ? `${base}?path=${encodeURIComponent(UPSTREAM_PATH)}&per_page=1`
      : `${base}/${encodeURIComponent(ref)}`;

  const token = process.env["GITHUB_TOKEN"];
  const response = await fetch(url, {
    headers: {
      accept: "application/vnd.github+json",
      "user-agent": "optfall-card-corpus",
      ...(token === undefined || token === ""
        ? {}
        : { authorization: `Bearer ${token}` }),
    },
  });
  if (!response.ok) {
    throw new Error(
      `Asking GitHub which commit to pin returned HTTP ${String(response.status)} ${response.statusText}. ` +
        "Not falling back to `main`: an unpinned corpus is the thing this script exists to prevent.",
    );
  }

  const payload: unknown = await response.json();
  const commit = Array.isArray(payload) ? payload[0] : payload;
  if (typeof commit !== "object" || commit === null) {
    throw new Error(`GitHub returned no commit for ${UPSTREAM_PATH}.`);
  }

  const record = commit as JsonRecord;
  const sha = record["sha"];
  const detail = record["commit"];
  const committer =
    typeof detail === "object" && detail !== null
      ? (detail as JsonRecord)["committer"]
      : undefined;
  const date =
    typeof committer === "object" && committer !== null
      ? (committer as JsonRecord)["date"]
      : undefined;

  if (typeof sha !== "string" || typeof date !== "string") {
    throw new Error(
      "GitHub's commit payload carried no sha or no date; refusing to write an unpinned corpus.",
    );
  }
  return { sha, committedAt: date };
}

/** The immutable raw URL for a commit — never `main`, which is not a version. */
function rawUrl(commit: string, path: string = UPSTREAM_PATH): string {
  return `https://raw.githubusercontent.com/${UPSTREAM_REPOSITORY}/${commit}/${path}`;
}

/** Fetch an immutable raw file, or throw — an error page is not data. */
async function fetchBytes(url: string): Promise<Uint8Array> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(
      `Fetching ${url} returned HTTP ${String(response.status)} ${response.statusText}.`,
    );
  }
  return new Uint8Array(await response.arrayBuffer());
}

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** Parse a JSON array of objects, naming `what` when it is not one. */
function jsonRecords(bytes: Uint8Array, what: string): readonly JsonRecord[] {
  const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
  if (!Array.isArray(parsed)) {
    throw new Error(`${what} is not a JSON array; it is ${describe(parsed)}.`);
  }
  return parsed.map((entry, index) => {
    if (typeof entry === "object" && entry !== null && !Array.isArray(entry)) {
      return entry as JsonRecord;
    }
    throw new Error(
      `${what} entry ${String(index)} is ${describe(entry)}, not an object.`,
    );
  });
}

/**
 * `set_id|edition` for every set edition upstream dates on or before
 * `committedAt`. An undated edition is absent, so it is never grafted — see
 * the header.
 */
function releasedEditions(
  sets: readonly JsonRecord[],
  committedAt: string,
): ReadonlySet<string> {
  const cutoff = Date.parse(committedAt);
  const released = new Set<string>();
  for (const set of sets) {
    const where = `set ${String(set["id"] ?? "(no id)")}`;
    const id = text(set, "id", where);
    for (const edition of records(set, "printings", where)) {
      const date = edition["initial_release_date"];
      if (typeof date !== "string") continue;
      if (Date.parse(date) <= cutoff) {
        released.add(`${id}|${text(edition, "edition", where)}`);
      }
    }
  }
  return released;
}

/* -------------------------------------------------------------------------- */
/* Serialising, and drift                                                       */
/* -------------------------------------------------------------------------- */

/** Two-space indent and a trailing newline — POSIX-text and `git diff`-shaped. */
function serialise(corpus: CardCorpus): string {
  return `${JSON.stringify(corpus, null, 2)}\n`;
}

/** First line at which two texts differ, 1-indexed, or `null` if they match. */
function firstDifferingLine(a: string, b: string): number | null {
  const left = a.split("\n");
  const right = b.split("\n");
  const limit = Math.max(left.length, right.length);
  for (let index = 0; index < limit; index += 1) {
    if (left[index] !== right[index]) return index + 1;
  }
  return null;
}

function argumentAfter(argFlag: string): string | undefined {
  const index = process.argv.indexOf(argFlag);
  if (index === -1) return undefined;
  return process.argv[index + 1];
}

function hasFlag(argFlag: string): boolean {
  return process.argv.includes(argFlag);
}

/* -------------------------------------------------------------------------- */
/* Run                                                                          */
/* -------------------------------------------------------------------------- */

const checkOnly = hasFlag("--check");
const allowWarnings = hasFlag("--allow-warnings");
const pinnedRef = argumentAfter("--ref");
const sourcePath = argumentAfter("--source");
const releasedRef = argumentAfter("--released-from");
const outDirectory = argumentAfter("--out-dir") ?? join(ROOT, CORPUS_DIRECTORY);

const log: string[] = [];

if (sourcePath !== undefined && pinnedRef === undefined) {
  throw new Error(
    "--source needs --ref: a file on disk cannot say which upstream commit it came from, " +
      "and a corpus that cannot name its commit is not pinned.",
  );
}

// ---------------------------------------------------------------------------
// Retrieve. The hash is of the retrieved bytes either way — a local file is
// hashed exactly as a downloaded one is, so `--source` with the right `--ref`
// produces a corpus indistinguishable from a fetched one.
// ---------------------------------------------------------------------------

const commit = await resolveCommit(pinnedRef);
const url = rawUrl(commit.sha);

let bytes: Uint8Array;
if (sourcePath === undefined) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(
      `Fetching ${url} returned HTTP ${String(response.status)} ${response.statusText}. ` +
        "Not writing a file; an error page is not the card database.",
    );
  }
  bytes = new Uint8Array(await response.arrayBuffer());
  log.push(`retrieved ${url}`);
} else {
  bytes = new Uint8Array(readFileSync(sourcePath));
  log.push(`read ${sourcePath} (local, pinned to ${commit.sha})`);
}

const source: CorpusSource = {
  repository: UPSTREAM_REPOSITORY,
  path: UPSTREAM_PATH,
  commit: commit.sha,
  committedAt: commit.committedAt,
  url,
  bytes: bytes.byteLength,
  sha256: createHash("sha256").update(bytes).digest("hex"),
};

// ---------------------------------------------------------------------------
// Read and trim.
// ---------------------------------------------------------------------------

const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
if (!Array.isArray(parsed)) {
  throw new Error(
    `${url} is not a JSON array of cards; it is ${describe(parsed)}.`,
  );
}

const upstream: readonly JsonRecord[] = parsed.map((entry, index) => {
  if (typeof entry === "object" && entry !== null && !Array.isArray(entry)) {
    return entry as JsonRecord;
  }
  throw new Error(
    `card ${String(index)} is ${describe(entry)}, not an object.`,
  );
});

const converted = upstream.map((card, index) =>
  toCorpusCard(
    card,
    `card ${String(index)} (${String(card["name"] ?? "unnamed")})`,
  ),
);

const pinnedCards = converted.filter((card) => card.printings.length > 0);
const unprinted: readonly UnprintedCard[] = converted
  .filter((card) => card.printings.length === 0)
  .map((card) => ({
    unique_id: card.unique_id,
    name: card.name,
    pitch: card.pitch,
  }));

// ---------------------------------------------------------------------------
// Graft released printings from a newer commit — `--released-from`, header.
// ---------------------------------------------------------------------------

let cards: readonly CorpusCard[] = pinnedCards;
let released: ReleasedGraft | null = null;
const graftWarnings: Warning[] = [];

if (releasedRef !== undefined) {
  const newer = await resolveCommit(releasedRef);
  const newerUrl = rawUrl(newer.sha);
  const setsUrl = rawUrl(newer.sha, UPSTREAM_SET_PATH);
  const newerBytes = await fetchBytes(newerUrl);
  const setsBytes = await fetchBytes(setsUrl);
  const newerUpstream = jsonRecords(newerBytes, newerUrl);
  const editions = releasedEditions(
    jsonRecords(setsBytes, setsUrl),
    newer.committedAt,
  );

  const pinnedById = new Map(pinnedCards.map((card) => [card.unique_id, card]));
  const pinnedPrintings = new Set(
    pinnedCards.flatMap((card) => card.printings.map((p) => p.unique_id)),
  );
  const seenCards = new Set<string>();
  const seenPrintings = new Set<string>();
  const graftedSets = new Set<string>();
  let newCards = 0;
  let addedPrintings = 0;
  const merged: CorpusCard[] = [];

  newerUpstream.forEach((record, index) => {
    const card = toCorpusCard(
      record,
      `${releasedRef} card ${String(index)} (${String(record["name"] ?? "unnamed")})`,
    );
    seenCards.add(card.unique_id);
    for (const printing of card.printings)
      seenPrintings.add(printing.unique_id);

    const graft = card.printings.filter(
      (printing) =>
        !pinnedPrintings.has(printing.unique_id) &&
        editions.has(`${printing.set_id}|${printing.edition}`),
    );
    for (const printing of graft) graftedSets.add(printing.set_id);
    addedPrintings += graft.length;

    const pinned = pinnedById.get(card.unique_id);
    if (pinned !== undefined) {
      merged.push(
        graft.length === 0
          ? pinned
          : { ...pinned, printings: [...pinned.printings, ...graft] },
      );
    } else if (graft.length > 0) {
      newCards += 1;
      merged.push({ ...card, printings: graft });
    }
  });

  const lostCards = pinnedCards.filter((c) => !seenCards.has(c.unique_id));
  const lostPrintings = [...pinnedPrintings].filter(
    (id) => !seenPrintings.has(id),
  );
  if (lostCards.length > 0 || lostPrintings.length > 0) {
    throw new Error(
      `--released-from ${newer.sha} lacks ${String(lostCards.length)} pinned ` +
        `card(s) and ${String(lostPrintings.length)} pinned printing(s), so it ` +
        "does not contain the pin. Graft only from a branch that has merged it.",
    );
  }

  graftWarnings.push(...unknownFields(newerUpstream));
  cards = merged;
  released = {
    commit: newer.sha,
    committedAt: newer.committedAt,
    url: newerUrl,
    sha256: sha256(newerBytes),
    setsUrl,
    setsSha256: sha256(setsBytes),
    sets: [...graftedSets].sort(),
    cards: newCards,
    printings: addedPrintings,
  };
  log.push(
    `released  ${newer.sha} (${newer.committedAt}): grafted ${String(addedPrintings)} ` +
      `printings, ${String(newCards)} new cards, sets ${released.sets.join(" ")}`,
  );
}

const counts = countCorpus(cards);
const warnings = [
  ...unknownFields(upstream),
  ...graftWarnings,
  ...duplicateIds([
    ...cards,
    ...converted.filter((card) => card.printings.length === 0),
  ]),
];

log.push(
  `upstream  ${UPSTREAM_REPOSITORY} ${UPSTREAM_PATH}`,
  `commit    ${source.commit} (${source.committedAt})`,
  `sha256    ${source.sha256} (${String(source.bytes)} bytes)`,
  "",
  `cards     ${String(counts.cards)}`,
  `names     ${String(counts.names)}`,
  `printings ${String(counts.printings)}`,
  `sets      ${String(counts.sets)}`,
  "",
  ...LEGALITY_FLAGS.map(
    (field) => `${field.padEnd(20)} ${String(counts.legality[field] ?? 0)}`,
  ),
  "",
  "dropped from cards.json:",
  ...Object.entries(DROPPED_CARD_FIELDS).map(
    ([field, why]) => `  ${field} — ${why}`,
  ),
  ...Object.entries(DROPPED_PRINTING_FIELDS).map(
    ([field, why]) => `  printings[].${field} — ${why}`,
  ),
  "",
  `unprinted ${String(unprinted.length)} — withheld from cards, listed in the envelope`,
  ...unprinted.map(
    (card) =>
      `  ${card.unique_id} ${card.name} (pitch ${card.pitch || "none"})`,
  ),
  "",
  `warnings  ${String(warnings.length)}`,
);
for (const warning of warnings)
  log.push(`  [${warning.kind}] ${warning.detail}`);

if (warnings.length > 0 && !allowWarnings) {
  log.push(
    "",
    "Refusing to write a corpus this script could not fully account for.",
    "An unknown field means the trim is discarding data nobody decided to discard.",
    "Carry it, add it to DROPPED_*_FIELDS with a reason, or pass --allow-warnings once a human has read the list.",
  );
  process.stdout.write(`${log.join("\n")}\n`);
  process.exitCode = 1;
} else {
  const envelope: CorpusEnvelope = {
    schemaVersion: SCHEMA_VERSION,
    source,
    rights: RIGHTS,
    legalityFlags: [...SEARCH_FLAG_FIELDS],
    counts,
    unprinted,
    released,
  };

  const outputs: readonly { readonly path: string; readonly body: string }[] = [
    {
      path: join(outDirectory, FULL_FILE),
      body: serialise({ ...envelope, cards }),
    },
  ];

  log.push("");

  for (const output of outputs) {
    const shown = relative(ROOT, output.path) || output.path;

    if (checkOnly) {
      let committed: string | null = null;
      try {
        committed = readFileSync(output.path, "utf8");
      } catch {
        committed = null;
      }

      if (committed === null) {
        log.push(
          `MISSING ${shown} — run \`bun run corpus:cards\` and commit the result.`,
        );
        process.exitCode = 1;
      } else if (committed === output.body) {
        log.push(`up to date  ${shown} (${String(output.body.length)} bytes)`);
      } else {
        const line = firstDifferingLine(committed, output.body);
        log.push(
          `DRIFT ${shown} — the committed corpus does not match this upstream commit.`,
          line === null
            ? "  (differs in trailing content)"
            : `  first difference at line ${String(line)}`,
          "  Run `bun run corpus:cards` and review the diff: it is the card changelog.",
        );
        process.exitCode = 1;
      }
    } else {
      mkdirSync(dirname(output.path), { recursive: true });
      writeFileSync(output.path, output.body, "utf8");
      log.push(`wrote ${shown} (${String(output.body.length)} bytes)`);
    }
  }

  process.stdout.write(`${log.join("\n")}\n`);
}
