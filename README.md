# Iwein – Reimwörterbuch

A two-part tool for extracting and browsing the rhyme vocabulary of the *Iwein* digital edition. The Python script builds a structured JSON dataset from the TEI source files; the static website lets scholars explore that dataset interactively.

---

## Files

| File | Purpose |
|---|---|
| `rhymes.py` | Extracts rhyme data from the TEI witnesses and writes `rhymes.json` |
| `rhymes.json` | Generated dataset (see schema below) |
| `index.html` | Static website shell |
| `site.js` | All browser-side logic for the website |

---

## 0. Repo Setup

```bash
git submodule init
git submodule update --remote
python3 -m venv venv
source venv/bin/activate
pip install ./heipy
```


## 1. Data extraction (`rhymes.py`)

### How to run

```bash
bash fetch_texts.sh
python rhymes.py texts    # extract data → rhymes.json
python rhymes.py --test   # run the built-in algorithm test suite
```

The script reads all `*.xml` files in `../texts/`, processes them, and overwrites `rhymes.json`.

### What it extracts

The TEI source encodes verse text inside `<lg>` (line group) elements, each containing two or more `<l>` (line) elements. The last word of each line is marked with a `@norm` attribute on its `<w>` element, carrying the normalised Middle High German form. Words in the same `<lg>` are considered rhyme partners.

For each rhyme word the script records:

- its normalised form (the dictionary key)
- its computed **rhyme ending** (see below)
- every occurrence where it rhymes with another word, including the source file and the verse numbers of both lines

Verse lines without a `@norm`-bearing final word (e.g. heavily damaged passages) are silently skipped. The search is restricted to `<body>` to avoid false matches in the TEI header.

### Rhyme-ending algorithm

The ending is extracted from the normalised form using MHG phonology:

1. **Suffix override** — if the word ends with a recognised derivational suffix, that suffix determines the ending directly, regardless of what precedes it. This handles adjectives and nouns whose root vowel would otherwise mislead the vowel-detection step.
2. **Unbetonte Vorsilben abziehen** — recognised unstressed prefixes (`ge-`, `be-`, `er-`, `ver-`, `zer-`, `ze-`, `ent-`, `emp-`, `mis-`, `vol-`, `ûz-`) are stripped **iteratively** until no further prefix can be removed, exposing the true stem. A small exception list prevents false stripping of words like *geben*, *erde*, *bein* that happen to start with a prefix string; the list is also checked after each intermediate stripping step (e.g. `ver-bergen` → `bergen` is protected, preventing a spurious second strip).
3. **Letzten langen Vokal oder Diphthong** (`â ê î ô û` or `üe öu uo ou ei ie iu`) in the stem → the ending starts there. Using the *last* prominent vowel rather than the first correctly handles compounds where the rhyme falls on the final element.
4. Else use the **first vowel** of the stem (short or umlaut vowel).
5. Else (no vowel in stripped stem) fall back to the first vowel in the whole word.
6. Else return the whole word.

#### Suffix overrides

Two etymologically distinct MHG adjective-forming suffixes are handled:

| Suffix family | Origin | Uninflected | Inflected forms | Ending |
|---|---|---|---|---|
| `-lich` | OHG `-lîh` | `ritterlich` | `-liche`, `-lichen`, `-liches`, `-lichem`, `-licher` | `ich`, `iche`, `ichen`, … |
| `-ec`/`-ic` + `-ig-` | OHG `-ag`/`-ig` | `sælic` → `ic` | `-ligen`, `-lige`, `-liger`, … | `ic`, `igen`, `ige`, … |

The two families sound identical in the uninflected final position (both end in [ɪç]) and therefore rhyme freely with each other and with `ich`, `mich`, `sich`. In inflected forms before a vocalic ending, however, they diverge: `-lich` keeps `ch` (*ritterlichen* [lɪxən]), while the `-ig-` suffix takes `g` (*sæligen* [lɪgən]). A correctly normalised edition uses `ch` for `-lich` words and `g` for `-ic`/`-ec` words even in inflected forms, and the algorithm respects that distinction.

Other suffixes handled: `-sam` → `am`, `-haft` → `aft`, `-unge` → `unge`, `-nisse` → `isse`.

#### Examples

| Input | → Ending | Explanation |
|---|---|---|
| *güete* | `üete` | Diphthong `üe` |
| *êre* | `êre` | Long vowel `ê` |
| *strîten* | `îten` | Long vowel `î` |
| *getân* | `ân` | Prefix `ge-`, long vowel `â` |
| *verlorn* | `orn` | Prefix `ver-`, first short vowel |
| *zebrâchen* | `âchen` | Prefix `ze-`, long vowel `â` |
| *sactuoch* | `uoch` | Compound: last diphthong `uo` |
| *ûzerkorn* | `orn` | Double prefix `ûz-` + `er-` |
| *ritterlich* | `ich` | Suffix `-lich` |
| *ritterlichen* | `ichen` | Suffix `-lich` inflected |
| *sæligen* | `igen` | Suffix `-ig-` inflected (OHG `-ag`) |
| *minnesam* | `am` | Suffix `-sam` |

#### Built-in test suite

`python rhymes.py --test` runs a suite of labelled test cases that covers all of the above categories. Exit code 0 = all pass. Add new cases to `_TESTS` in `rhymes.py` whenever a new edge case is identified.

### JSON schema

```json
{
  "<normalised-word>": {
    "ending": "<rhyme-ending>",
    "rhymes": [
      {
        "word":          "<partner-word>",
        "file":          "<source-filename>",
        "verse":         "<verse-number-of-this-word>",
        "partner_verse": "<verse-number-of-partner>",
        "spelling":      "<original spelling of this word in this witness>"
      }
    ]
  }
}
```

Each rhyme couplet is stored **twice** — once from each word's perspective — so that the full rhyme history of any individual word can be looked up directly by key. The `spelling` field carries the original graphic form of the word as it appears in the manuscript (text content of the `<w>` element), before normalisation. The current dataset contains **2,246 unique rhyme words** drawn from 35 witnesses.

---

## 2. Browser application (`index.html` + `site.js`)

### How to run

The site fetches `rhymes.json` at runtime, so it must be served over HTTP:

```bash
python -m http.server 8000
```

Then open `http://localhost:8000` in a browser.

### Tabs

#### Nach Reimwort

Browse all 2,246 normalised rhyme words alphabetically.

- **Search box** — live filter by substring.
- **A–Z jump buttons** — scroll the list to the first word starting with that letter (hidden while a search query is active).
- **Detail panel** — click any word to see its rhyme ending and a grouped list of rhyme partners. Partners with the same verse pair across multiple manuscripts are collapsed into a single row: `A, B, D 5738↔5737`. Each partner word is a link that navigates to that word's own entry.

#### Nach Reimendung

Browse all unique rhyme endings.

- **Search box** — live filter by substring.
- **Sort toggle** — switch between alphabetical order (`A–Z`) and frequency order (`Häufigkeit`, descending by total number of rhyme occurrences).
- The count badge next to each ending shows how many distinct words share it.
- **Detail panel** — click an ending to see all words that share it in a collapsible accordion. Each word starts collapsed; expand it to reveal its rhyme partners (same grouped format as the Reimwort tab).

#### Statistik

Four charts giving a quantitative overview of the rhyme data:

| Chart | What it shows |
|---|---|
| Top 25 Endungen nach Häufigkeit | The 25 most frequent rhyme endings by total attested occurrences |
| Reimbelege pro Handschrift | Number of unique rhyme pairs per manuscript witness |
| Verteilung: Wörter pro Endung | How many endings are shared by 1, 2, 3, 4, 5–9, or 10+ distinct words |
| Häufigste Reimpaare | The 20 most frequently attested word pairs across all witnesses |

Charts are rendered by [Chart.js 4](https://www.chartjs.org/) and built lazily on first tab open.

### Manuscript sigla

The application derives the manuscript siglum from the source filename by stripping the `Iwein_` prefix and the `_<location>.xml` suffix: `Iwein_A_Heidelberg.xml` → `A`.

---

## Dependencies

### Python

| Package | Role |
|---|---|
| `lxml` | XML parsing |
| `heipy` | `HeiEditionsParser` (DTD resolution, entity handling for heiEDITIONS files) |

### Browser (CDN, no install required)

| Library | Version | Role |
|---|---|---|
| Bootstrap | 5.3.3 | Layout and UI components |
| Chart.js | 4.4.3 | Statistics charts |
