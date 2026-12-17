// What the browser gets of the spell checker: bundled by build-spelling.mjs, used by public/spelling.js.
import { decodeTrie, editDistance, mapDictionaryInformationToWeightMap } from 'cspell-trie-lib';
import english from '@cspell/dict-en_us/cspell-ext.json';

export const openDictionary = (bytes) => decodeTrie(bytes);
/** Which mistakes people make more often than others, as the dictionary describes them. */
export const weightMap = mapDictionaryInformationToWeightMap(english.dictionaryDefinitions[0].dictionaryInformation);
export { editDistance };
