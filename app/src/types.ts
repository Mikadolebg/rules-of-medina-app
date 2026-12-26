/** editions of the book, that is, page languages */
export type Lang = 'ar' | 'en' | 'fr' | 'ur' | 'id' | 'ms' | 'bn' | 'hi' | 'fa' | 'ru' | 'es' | 'it' | 'pt' | 'sq' | 'ha' | 'sw' | 'ff' | 'ml' | 'zh'
export type Direction = 'rtl' | 'ltr'
/** x, y, width, height as a percentage of the page */
export type Box = readonly [number, number, number, number]
/** paragraph of a translation: its box, then the first and the last unit that say the same in Arabic */
export type Zone = readonly [number, number, number, number, number, number]
export type Span = readonly [number, number]
export type UnitKind = 'head' | 'title' | 'label' | 'cell' | 'word' | 'join' | 'text'

export interface Unit {
  readonly k: UnitKind
  readonly tx: string
  /** module of the page (lesson, set of examples); -1 = header */
  readonly g: number
  /** boxes per edition (translations inherit the French ones, see boxesOf); several boxes when a text spans two lines */
  readonly b: Partial<Record<Lang, readonly Box[]>>
  /** audio segments (seconds) in the recording of the page */
  readonly a: readonly Span[]
  /** units joined by a linked reading */
  readonly of?: readonly number[]
  /** letters read in each segment: [start, width] in % of the box, in the Arabic and English editions */
  readonly st?: readonly Span[]
  /** the same letters in a translation: how far they move, in % of its box, and how much wider they get;
   *  or their own places, when the word is drawn differently */
  readonly fit?: Partial<Record<Lang, { readonly by: Span } | { readonly st: readonly Span[] }>>
  /** quiz answer: two boxes with the same sound share the same key */
  readonly q?: string
}

export interface Page {
  readonly n: number
  readonly ch: number
  /** the page has a recording */
  readonly sound: boolean
  readonly u: readonly Unit[]
  /** paragraphs of the translations, on the pages of text: they follow the Arabic paragraph by paragraph, not word by word */
  readonly t?: Partial<Record<Lang, readonly Zone[]>>
}

export interface Chapter {
  readonly n: number
  readonly page: number
}

export interface Book {
  readonly pages: readonly Page[]
  readonly chapters: readonly Chapter[]
}
