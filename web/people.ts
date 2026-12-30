// The realistic people that come with monoCut, and what can be changed about them.
import type { Prop } from './look'

/** What can be chosen about a person, with what it is when nothing is chosen. */
export const WEAR = { personHair: 'short', personHairC: '#3a261a', personSkin: '#c98f72', personLips: '#b0605a', personEyes: '#54452f', personTop: '#5d6b5a', personLegs: '#262b36', personShoes: '#1b1b1d' }
export interface Who { name: string; shape: Record<string, number>; s: Partial<typeof WEAR>; v?: Record<string, number> }
export const PEOPLE: Record<string, Who> = {
  maya: { name: 'Maya', shape: { maya: 1, slim: 0.8, woman: 1 }, s: { personHair: 'long', personSkin: '#c58a66', personHairC: '#2a1a12', personLips: '#a5564c', personEyes: '#3d2a1c', personTop: '#8a3b34' } },
  omar: { name: 'Omar', shape: { omar: 1, slim: 0.45, man: 1 }, s: { personSkin: '#b87f5c', personHairC: '#1c1410', personLips: '#a06450', personEyes: '#3d2a1c', personTop: '#34424e' }, v: { personStubble: 75 } },
  lin: { name: 'Lin', shape: { lin: 1, slim: 0.8, woman: 1 }, s: { personHair: 'bob', personSkin: '#d9a583', personHairC: '#15110f', personEyes: '#33241a', personTop: '#e4ddd0' } },
  leo: { name: 'Leo', shape: { leo: 1, slim: 0.45, man: 1 }, s: { personSkin: '#dca488', personHairC: '#6b4526', personLips: '#c07a6c', personEyes: '#6d7f5a', personTop: '#4f5b43' }, v: { personStubble: 45 } },
  nora: { name: 'Nora', shape: { nora: 1, slim: 0.8, woman: 1 }, s: { personHair: 'long', personSkin: '#e0ab8f', personHairC: '#8a5a30', personEyes: '#5a7484', personTop: '#3e5468' }, v: { personFreckles: 40 } },
  sam: { name: 'Sam', shape: { sam: 1, slim: 0.45, man: 1 }, s: { personHair: 'buzz', personSkin: '#593625', personHairC: '#100d0c', personLips: '#5a322b', personEyes: '#2c1d14', personTop: '#d8d4cb' }, v: { personStubble: 35 } },
  ada: { name: 'Ada', shape: { ada: 1, slim: 0.8, woman: 1 }, s: { personHair: 'bob', personSkin: '#6b4330', personHairC: '#15100e', personLips: '#7a4038', personEyes: '#33211a', personTop: '#c9973f' } },
  ken: { name: 'Ken', shape: { ken: 1, slim: 0.45, man: 1 }, s: { personSkin: '#d6a27c', personHairC: '#12100f', personLips: '#b9786a', personEyes: '#2f221a', personTop: '#6c7075' }, v: { personStubble: 15 } },
}
export const HAIRCUTS: Record<string, string> = { short: 'Short', buzz: 'Buzz cut', bob: 'To the shoulders', long: 'Long', none: 'No hair' }
/** Colors with a name for the panel. */
export const COATS: [keyof typeof WEAR, string][] = [['personSkin', 'Skin'], ['personHairC', 'Hair color'], ['personEyes', 'Eyes'], ['personLips', 'Lips'], ['personTop', 'Sweater'], ['personLegs', 'Trousers'], ['personShoes', 'Shoes']]
export function personProps(): Record<string, Prop> {
  const p = (label: string): Prop => ({ group: 'person', label, def: 0, min: 0, max: 100, step: 1, unit: '%' })
  return { personStubble: p('Stubble'), personFreckles: p('Freckles') }
}
export function personStrings(): Record<string, (v: string) => boolean> {
  return { personHair: (v) => v in HAIRCUTS, ...Object.fromEntries(COATS.map(([n]) => [n, (v: string) => /^#[a-f0-9]{6}$/i.test(v)])) }
}
/** The shapes of all people in one file. A changed file gets a new number, so that older versions keep theirs. */
export const PEOPLE_FILE = { url: 'https://7sinsmonocut.github.io/monoCut/people-1.bin', size: 2300065, sha256: '098563ec196931047138a1277ea1494a835cbe4e0696dd5b31c598d5a724fdfc' }
/** Which person a small `.person` file means. */
export const personFile = (who: string) => new File([JSON.stringify({ monocut: 'person', person: who })], PEOPLE[who].name + '.person', { type: 'application/json' })
