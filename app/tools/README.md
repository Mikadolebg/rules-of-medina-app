# How the data was made

These scripts turn the official PDFs and MP3s into `public/data/book.json` and `public/pages/`. They expect a working folder `S` containing `dl/{ar1,en,fr}/book.pdf`, and run in this order:

| Script | What it does |
|---|---|
| `list_audio.py` | lists the official MP3s from the pages the QR codes point to |
| `strip_images.py` | removes the 467 KB image hidden in each MP3, without touching the sound |
| `assets.py`, `icon.py`, `droid.py` | SVG pages, covers, web and Android icons |
| `cells.py`, `frgrid.py` | position of the boxes (Arabic and English, then French) |
| `seg.py` | splits each MP3 into segments separated by silence |
| `refine.py` | restores starts and ends of sounds too short for `seg.py` to see |
| `asr.py` | transcribes the segments locally (Whisper, on a graphics card) |
| `fix_segments.py` | separates two sentences that run together in the recording of page 20 |
| `lex.py` | words of the book, and the spelling-out rule explained on pages 22 and 44 |
| `titles.py` | exact sentences of the headers and titles, as they are read |
| `align.py`, `boxes.py`, `textpages.py` | link segments, words and boxes; a title is only placed if it is heard |
| `build.py` | writes `book.json` |
| `verify.py` | check: word heard in the last segment against the written word |
| `review.py` | check: each sound against the text under its box, and a search for shifts |
| `reviewtext.py` | same check for the text pages |
| `compare.py` | finds the words that differ between editions |

For the 16 editions added later (PDFs in `books/`):

| Script | What it does |
|---|---|
| `ed.py` | list of editions and their quirks |
| `svg17.py` | converts the pages and extracts their images |
| `cluster.py`, `inkcheck.py` | group identical images, stroke by stroke |
| `cells17.py`, `shift.py` | compare each box with the French one, already checked, and measure shifts |
| `boxes17.py`, `merge17.py` | boxes specific to each edition, added to `book.json` |
| `checktitles.py` | check: titles and labels at the right height in every edition |
| `assets17.py` | writes `public/pages/` for the 19 editions |
| `ownpaths.py` | puts the outlines that only one page uses into that page, so that the first page loads faster |

For the letters underlined at each sound and the words lit up in the long sentences, on top of the `book.json` written above (`book.json` is given as an argument, `S` is the working folder):

| Script | What it does |
|---|---|
| `letters.py S book.json` | place of each letter, including joined and small ones; long vowels written as a small alif; sentences read again in parts (page 87); cuts between words |
| `words.py`, `phrases.py` | time of each word in the long passages, then one zone per phrase; chapter bands and titles |
| `point11.py` | moves point 11, read at the end of the recording of page 6, to page 7 where it is printed |
| `fit.py`, `warp.py` | find each word in the 17 other editions, where it is moved or drawn wider |
| `translations.py` | writes the result, only where an edition differs from the French layout |
| `paragraphs.py` | pages of explanations in the 18 translations: finds the paragraphs and pairs each one with the Arabic one that says the same; also the names in the page headers |
| `frontpages.py` | the same for the title page, the chart, the preface, the numbers and the contents |

Last of all, `bounds.py` moves the start and the end of each sound to its first and last vibration. The start of a letter is its consonant, so a sound that starts 50 ms late is a wrong letter. After that, `npm run sounds` must find nothing outside of the sounds.

`tests/book.test.ts` then requires that every sound of every word underlines its letters, in all 19 editions, and that everything that is read lights up, except what an edition doesn't print.

The last review compared 4,117 sounds with their transcripts, and 94.2% matched. Most of the others are single letters that Whisper hears badly.

Needs `pymupdf numpy pillow opencv-python-headless faster-whisper`, plus `ffmpeg`.
