#!/usr/bin/env python3
"""
Build a rhymes dictionary from Iwein TEI editions.

For each verse-final word (last <w> with @norm inside <l>), records which
other words in the same <lg> it rhymes with, together with file and verse
provenance.  Each word entry also carries the extracted rhyme ending.

Output: rhymes.json in the project root.
"""

import json
from pathlib import Path
from itertools import combinations

from lxml import etree as et
from heipy.parsers import HeiEditionsParser
from heipy.namespaces import tei_ns, xml_ns

# Clark-notation tags built with the Namespace / operator
_W      = tei_ns / 'w'
_L      = tei_ns / 'l'
_LG     = tei_ns / 'lg'
_BODY   = tei_ns / 'body'
_XML_ID = xml_ns / 'id'


# ---------------------------------------------------------------------------
# Reimendung – Extraktion der Reimsilbe
# ---------------------------------------------------------------------------
#
# Konventionen für normalisierte mhd. Wortformen:
#   Lange Vokale:  â ê î ô û  (Zirkumflex)
#   Umlaute/Ligaturen: ä ö ü æ œ
#   Diphthonge:    üe öu uo ou ei ie iu

# Diphthonge (Reihenfolge wichtig: immer von links nach rechts prüfen)
_DIPHTHONGS       = ["öu", "üe", "uo", "ou", "ei", "ie", "iu"]
# Lange Einzelvokale (mit Zirkumflex)
_LONG_VOWELS      = set("âêîôûæœ")
# Kurze Vokale und Umlaute
_SHORT_VOWELS     = set("aeiou")
_UMLAUT_VOWELS    = set("äöü")
# Alle Vokale (für den Fallback auf den ersten vorhandenen Vokal)
_ALL_VOWELS       = _LONG_VOWELS | _SHORT_VOWELS | _UMLAUT_VOWELS 

# Unbetonte Vorsilben, die vor der Reimsilbenbestimmung abgezogen werden.
# Reihenfolge beachten: längere Varianten zuerst (z.B. "zer" vor "ze").
_UNSTRESSED_PREFIXES = [
    "an",
    "ant",
    "allent", "aller",
    "be",
    "er", 
    "ent", "en",
    "emp", 
    "ge",
    "her",
    "in",
    "misse", "mis",
    "nâch",
    "sune",
    "ober",
    "über",
    "under",
    "un",
    "ûzer",
    "ûz",
    "vür",
    "ver", "vol",
    "wider",
    "zer", "ze",
]

"Common first parts of composita"
_COMPOSITA_STEM = [
    "ander", 
    "bein",
    "doner", 
    "hant", "houbet", 
    "kampf",
    "îsen",
    "mitten",
    "tavel", "tobe", "tôt", "trût", 
    "vuoz", 
    "wunsch", 
    "zouber"
]

# Wörter, die zufällig wie Vorsilbe + Stamm aussehen, aber keine
# Präfixbildungen sind (verhindert falsche Präfixabtrennung).
_NO_PREFIX = {
    "angen",
    "beste", "beide", "beiden", "bein",
    "ende", "enden", "endet",
    "erden",
    "geben", "geber", "gegen", "gele", "gelp", 
    "gelten", "gelt", "gên", "genist", "gern", "gerne", "ger", 
    "gest", "bein", "bërc", "berg", "bern", "bëse",
    "gerte", 
    "innen",
    "best", "bete", "beten", "bette", "bëtten",
    "bergen", "borgen",
    "erde", "ërc", "ërge", "ern", "ernst", "erste",
    "herre", "herren", "hert", "herte", "herten", "herz", "herze", "herzen", "herzes",
    "obere",
    "unden",
    "verre",
    "vol", "volle", "volk",
    "werte"
}



# Derivational suffixes that override the vowel-detection algorithm.
# Checked against the full lowercased word before prefix stripping.
# Longer entries must come first so a shorter one cannot mask a longer one.
_SUFFIX_ENDINGS: list[tuple[str, str]] = [
    ("ander", "er"),
    
    ("ellenden", "enden"),
    ("ellende", "ende"),
    
    ("geben", "eben"),
    
    ("hant", "ant"),
    ("haft", "aft"),
    ("halben", "alben"),
    
    ("inne", "inne"),
    ("inder", "inder"),
    
    ("ligem", "igem"),
    ("ligen", "igen"),
    ("liger", "iger"),
    ("liges", "iges"),
    ("lige", "ige"),
    ("lic", "ic"),
    ("lichem", "ichem"),
    ("lichen", "ichen"),
    ("licher", "icher"),
    ("liches", "iches"),
    ("liche", "iche"),
    ("lich", "ich"),
    
    ("man", "an"),
    ("mas", "as"),
    
    ("rehte", "ehte"),
    ("rich", "ich"),
    
    ("samt", "amt"),
    ("sam", "am"),
    ("sanc", "anc"),
    ("spil", "il"),
    ("stunt", "unt"),
    
    ("tac", "ac"),
    ("tage", "age"),
    ("tagen", "agen"),
    
    ("nisse", "isse"),
    ("unge", "unge"),
    
    ("valt", "alt"),
    ("vart", "art"),
    ("var", "ar"),
    ("varn", "arn"),
    
    ("zaher", "aher")
]


_COMPOSITA: list[tuple[str, str]] = [
    ("slegetor", "or"),
    ("bürgetor", "or"),
    ("suochhunt", "unt"),
]


_AUSNAHMEN: list[tuple[str, str]] = [
    ("iedoch", "och"),
    ("calogreant", "ant"), 
    ('lunet', 'et'),
    ("willekomen", "omen"),
    ("gewant", "ant"),
    ("divinitas", "as"),
    ("Equitâniam", "am"),
    ("Alexander", "ander"),
    ("Amander", "ander"),
    ("Arlac", "ac"),
    ("Ganatulander", "ander"),
]


def _tokenize_vowels(word: str) -> list[tuple[str, int]]:
    """
    Scannt das Wort von links nach rechts und gibt alle Vokalpositionen zurück.
    Diphthonge werden als Einheit erfasst (2-Zeichen-String).
    Rückgabe: Liste von (vokal_string, startindex).
    """
    vowels = []
    i = 0
    while i < len(word):
        if i + 1 < len(word) and word[i:i+2] in _DIPHTHONGS:
            vowels.append((word[i:i+2], i))
            i += 2
        else:
            if word[i] in _ALL_VOWELS:
                vowels.append((word[i], i))
            i += 1
    return vowels


def _strip_prefix(word: str) -> tuple[str, int]:
    """
    Entfernt alle unbetonten Präfixe vom Wort.
    Rückgabe: (stamm, offset).

    Bedingung: Der verbleibende Stamm muss mindestens einen Vokal
    und 2 Zeichen haben, damit es sich um einen echten Stamm handelt.
    _NO_PREFIX wird bei jedem Schritt geprüft, um falsche Mehrfach-
    abtrennung zu verhindern (z.B. ver-bergen → bergen, nicht rgen).
    """
    if word.lower() in _NO_PREFIX:
        return word, 0
    total_offset = 0
    current = word
    for pref in _COMPOSITA_STEM + _UNSTRESSED_PREFIXES:
        if word.lower().startswith(pref):
            rest = current[len(pref):]
            if _tokenize_vowels(rest) and len(rest) >= 2:
                total_offset += len(pref)
                current = rest
                # un- is a special prefix, can be added to a word with another one, so we test again
                if pref == 'un':
                    current, inner_offset = _strip_prefix(current)
                    total_offset += inner_offset
                break
    return current, total_offset



def get_rhyme_ending(norm: str) -> str:
    """
    Extrahiert die Reimendung eines normalisierten mhd. Wortes.

    Algorithmus:
      1. Unbetonte Vorsilbe abziehen (ge-, be-, er-, ver-, zer-, ze-,
         ent-, emp-, mis-, vol-)
      2. Im Stamm: letzten langen Vokal oder Diphthong suchen
         → Reimendung beginnt an dieser Position
      3. Kein langer Vokal / Diphthong im Stamm: ersten Vokal des Stammes nehmen
      4. Kein Vokal im Stamm: ersten Vokal im Gesamtwort
      5. Kein Vokal gefunden: Gesamtwort zurückgeben

    Der LETZTE prominente Vokal (statt des ersten) behandelt Komposita korrekt:
    sactuoch → uoch (letzter Diphthong 'uo'), barvuoz → uoz.

    Beispiele:
        güete     → üete   (Diphthong 'üe')
        êre       → êre    (langer Vokal 'ê')
        strîten   → îten   (langer Vokal 'î')
        getân     → ân     (Vorsilbe 'ge-', langer Vokal 'â')
        verlorn   → orn    (Vorsilbe 'ver-', kein langer Vokal → erster kurzer)
        zebrâchen → âchen  (Vorsilbe 'ze-', langer Vokal 'â')
        sactuoch  → uoch   (kein Präfix, letzter Diphthong 'uo')
    """
    if not norm or not norm.strip():
        return norm
    word = norm.strip().lower()
    stem, stem_offset = _strip_prefix(word)
    for suffix, ending in _SUFFIX_ENDINGS:
        if word.endswith(suffix):
            return ending
    for composita, ending in _COMPOSITA:
        if stem == composita:
            return ending
    for ausnahme, ending in _AUSNAHMEN:
        if stem == ausnahme:
            return ending
    stem_vowels = _tokenize_vowels(stem)
    if stem_vowels:
        # Langer Vokal oder Diphthong gilt als hauptbetont; bei mehreren
        # (z.B. Komposita) zählt der letzte.
        prominent = [(v, i) for v, i in stem_vowels
                     if len(v) == 2 or v in _LONG_VOWELS]
        if prominent:
            stressed_pos = stem_offset + prominent[-1][1]
        elif len(stem_vowels) >= 2:
            # 2 oder mehr kurze Vokale, wir nehmen die vorletzte
            stressed_pos = stem_offset + stem_vowels[-2][1]
        else:
            # Nur eine kurze Vokale: ersten Stammvokal nehmen
            stressed_pos = stem_offset + stem_vowels[0][1]
    else:
        # Kein Vokal im Stamm nach Präfixabzug: Fallback auf Gesamtwort
        all_vowels = _tokenize_vowels(word)
        if all_vowels:
            stressed_pos = all_vowels[0][1]
        else:
            return word
    return word[stressed_pos:].replace(' ', '')


# ---------------------------------------------------------------------------
# TEI extraction
# ---------------------------------------------------------------------------

def get_original_spelling_child(elem:et.Element) -> str:
    if elem.tag in [tei_ns / x for x in [
        'am', 'abbr', 'de', 'corr', 'reg', 'metamark', 'note', 
    ]]:
        return ''
    
    if elem.attrib.get('ana') is not None and "hc:AbbreviatedTokenSegment" in elem.attrib.get('ana'):
        return ''
    
    result = (elem.text or '').strip()
    for child in elem:
        result += get_original_spelling_child(child)
    result += (elem.tail or '').strip()
    return result

def get_original_spelling(w_elem) -> str:
    """Return the the original spelling as in the <w> element."""
    result = (w_elem.text or '').strip()
    for child in w_elem:
        result += get_original_spelling_child(child)
    return result


def last_normed_word(l_elem) -> tuple[str, str] | None:
    """Return (norm, spelling) of the last <w norm="…"> inside an <l>, or None."""
    candidates = l_elem.findall(f'.//{_W}[@norm]')
    if not candidates:
        return None
    w = candidates[-1]
    return w.get('norm'), get_original_spelling(w)


def verse_number(l_elem) -> str:
    """Return the verse number (@n) or fall back to @xml:id."""
    return l_elem.get('n') or l_elem.get(_XML_ID, '')


def process_files(texts_dir: Path, parser) -> dict:
    """
    Parse all XML files in *texts_dir* and return the rhymes dictionary.

    Structure::

        {
          "<norm>": {
            "ending": "<rhyme-ending>",
            "rhymes": [
              {
                "word":          "<partner-norm>",
                "file":          "<filename>",
                "verse":         "<n of this word's line>",
                "partner_verse": "<n of partner's line>"
              },
              ...
            ]
          },
          ...
        }
    """
    rhymes: dict = {}

    for xml_file in sorted(texts_dir.glob('*.xml')):
        filename = xml_file.name
        print(f"  {filename}")

        try:
            tree = et.parse(str(xml_file), parser)
        except Exception as exc:
            print(f"    WARNING: could not parse – {exc}")
            continue

        root = tree.getroot()

        # Restrict to the <text> body to avoid spurious matches in headers
        body = root.find(f'.//{_BODY}')
        body_scope = body if body is not None else root

        for lg in body_scope.findall(f'.//{_LG}'):
            # Only direct <l> children (avoids double-counting nested <lg>)
            lines = lg.findall(_L)
            if len(lines) < 2:
                continue

            # Collect (norm, verse_n, spelling) for lines that have a normed final word
            line_data = []
            for l_elem in lines:
                result = last_normed_word(l_elem)
                if result:
                    norm, spelling = result
                    line_data.append((norm, verse_number(l_elem), spelling))

            if len(line_data) < 2:
                continue

            # All pairs within the same lg rhyme with each other
            for (w1, v1, s1), (w2, v2, s2) in combinations(line_data, 2):
                for word, verse, spelling, partner, partner_verse in [
                    (w1, v1, s1, w2, v2),
                    (w2, v2, s2, w1, v1),
                ]:
                    entry = rhymes.setdefault(word, {
                        "ending": get_rhyme_ending(word),
                        "rhymes": [],
                    })
                    entry["rhymes"].append({
                        "word":          partner,
                        "file":          filename,
                        "verse":         verse,
                        "partner_verse": partner_verse,
                        "spelling":      spelling,
                    })

    return rhymes


# ---------------------------------------------------------------------------
# Tests  (python rhymes.py --test)
# ---------------------------------------------------------------------------

_TESTS: list[tuple[str, str]] = [
    # Lange Vokale / Diphthonge (kein Präfix)
    ("êre",           "êre"),
    ("güete",         "üete"),
    ("strîten",       "îten"),
    ("hœren",         "œren"),
    ("triuwe",        "iuwe"),
    ("ougen",         "ougen"),
    ("sactuoch",      "uoch"),     # Kompositum: letzter Diphthong zählt
    ("barvuoz",       "uoz"),      # Kompositum: letzter Diphthong zählt
    # Einfaches Präfix
    ("getân",         "ân"),       # ge-
    ("verlorn",       "orn"),      # ver-
    ("entwîchen", "îchen"), # en-
    ("erkorn",        "orn"),      # er-
    ("erkant",        "ant"),      # er-
    ("zebrâchen",     "âchen"),    # ze-
    ("gebunden",      "unden"),    # ge-
    ("behalten",      "alten"),    # be-
    ("vertragen",     "agen"),     # ver-
    ("vergezzen",     "ezzen"),     # ver-
    ("verzaget",     "aget"),     # ver-
    ("entslâfen",     "âfen"),     # ent-
    ("zerbrochen",    "ochen"),    # zer-
    ("allenthalben", "alben"),     # allent-
    # Lang Präfix
    ("ûzerkorn",      "orn"),      # ûzer-
    ("ûzerwelt",      "elt"),      # ûzer-
    # Präfix und Ausnahme
    ("unwillekomen", 'omen'),
    # _NO_PREFIX-Schutz
    ("geben",         "eben"),     # nicht ge- + ben
    ("bein",          "ein"),      # nicht be- + in
    ("beiden",        "eiden"),    # nicht be- + eiden
    ("verbergen",     "ergen"),    # ver- ok, dann bergen geschützt
    # Special negation prefix un- and another prefix
    ("unverre", "erre"),
    ("ungemach", "ach"),
    ("unverzaget", "aget"),
    # Suffix -lich (uninflektiert)
    ("ritterlich",    "ich"),
    ("wunderlich",    "ich"),
    ("billich",       "ich"),
    ("mislich",       "ich"),
    ("angestlich",    "ich"),
    ("sicherlich",    "ich"),
    # Suffix -liche / -lichen / -liches / -lichem / -licher
    ("ritterliche",   "iche"),
    ("ritterlichen",  "ichen"),
    ("lasterlichen",  "ichen"),
    ("manlichen",     "ichen"),
    ("ritterliches",  "iches"),
    ("ritterlichem",  "ichem"),
    ("ritterlicher",  "icher"),
    # Suffix -lig- (inflektierte -ec/-ic-Formen, z.B. sælic → sæligen)
    ("sæligen",       "igen"),
    ("ritterligen",   "igen"),
    ("ritterlige",    "ige"),
    ("ritterliger",   "iger"),
    # Suffix -sam / -haft / -unge / -nisse
    ("minnesam",      "am"),
    ("manhaft",       "aft"),
    ("minunge",       "unge"),
    ("bekantnisse",   "isse"),
    # Ausnahmen
    ("Calogreant", "ant"),
    ("Lunet", "et"),
    ("iedoch", "och"),
    ###
    ('klôsterman', 'an'),
    ('obergewant', 'ant'),
    ('îsengewant', 'ant'),
    ('gewant', 'ant'),
    ('want', 'ant'),
    ('beingewant', 'ant'),
]


def run_tests() -> bool:
    passed = failed = 0
    for word, expected in _TESTS:
        got = get_rhyme_ending(word)
        if got == expected:
            print(f"  PASS  {word:22s} → {got}")
            passed += 1
        else:
            print(f"  FAIL  {word:22s} → {got!r:15s}  (expected {expected!r})")
            failed += 1
    print(f"\n{passed} passed, {failed} failed.")
    return failed == 0


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------
if __name__ == '__main__':
    import sys

    if '--test' in sys.argv:
        sys.exit(0 if run_tests() else 1)

    texts_dir    = Path(sys.argv[1])
    output_file  = Path(__file__).parent / 'rhymes.json'

    print(f"Parsing TEI files in {texts_dir} …")
    parser = HeiEditionsParser(resolve_entities=True)
    rhymes = process_files(texts_dir, parser)

    print(f"\n{len(rhymes)} unique rhyme words found.")
    print(f"Writing → {output_file}")

    with open(output_file, 'w', encoding='utf-8') as fh:
        json.dump(rhymes, fh, ensure_ascii=False, indent=2)

    print("Done.")
