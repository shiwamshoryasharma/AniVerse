import { readFileSync } from 'node:fs';
import { RustWebParser } from '../../app/core/sources/webParser';
import {describe,expect,it} from 'vitest';
import {broaderSearch,discoveryScore} from '../../app/core/metadata/search';
const parser = new RustWebParser(() => readFileSync('dist/electron/web-parser.wasm'));
import type { MediaCard } from '../../app/shared/types';
import { localMatches, parseSearch, rankSuggestions } from '../../frontend/src/lib/searchDiscovery';

it('ranks shared recommendations above genre-only matches and fills with eligible trending titles', () => {
  const card = (id: number, genres: string[], extra: Partial<MediaCard> = {}) => ({ id, genres, ...extra }) as MediaCard;
  const recent = [card(1, ['Drama']), card(2, ['Drama', 'Romance'])];
  const exactGenre = card(3, ['Drama', 'Romance']);
  const related = card(4, ['Adventure']);
  const trending = card(5, ['Sports']);
  const excluded = card(6, ['Drama']);
  const mature = card(7, ['Drama'], { isAdult: true });
  const upcoming = card(8, ['Drama'], { status: 'NOT_YET_RELEASED' });
  const items = rankSuggestions([trending, exactGenre, excluded, mature, upcoming, related], recent,
    [[related, excluded, mature, upcoming], [related]], new Set([6]), false);
  expect(items.personalized).toBe(true);
  expect(items.items.map(({ id }) => id)).toEqual([4, 3, 5]);
});
it('ranks exact, partial and typo discovery matches while accepting native/romaji aliases',()=>{
 expect(discoveryScore('cowboy beebop',['Cowboy Bebop'])).toBeGreaterThan(discoveryScore('cowboy beebop',['Cowboy Adventures']));
 expect(discoveryScore('cowboy',['Cowboy Bebop'])).toBeGreaterThan(0.9);
 expect(discoveryScore('カウボーイ',['Cowboy Bebop','カウボーイビバップ'])).toBe(1.5);
 expect(discoveryScore('sousou',['Frieren: Beyond Journey’s End','Sousou no Frieren'])).toBeGreaterThan(0.9);
 expect(discoveryScore('bebop',['Unrelated Series'])).toBe(0);
 const aliased = [['Cowboy Adventure'], ['カウボーイビバップ'], ['Cowboy Bebop'], ['Cowboy Bebop']];
 const result = parser.metadataSearch('Cowboy Beebop', aliased);
 expect(result.scores).toEqual(aliased.map(aliases => discoveryScore('Cowboy Beebop', aliases)));
 expect(result.order.slice(0, 2)).toEqual([2, 3]);
 expect(parser.metadataSearch('カウボーイ', aliased).order[0]).toBe(1);
});
it('limits broadening to a meaningful query word and retains Japanese search variants',()=>{
 expect(broaderSearch('Cowboy beebop')).toBe('cowboy');
 expect(broaderSearch('カウボーイビバップ')).toBeNull();
 expect(parser.searchQueries(['English Series','Romaji Series','日本語タイトル','Alternate Name'])).toContain('日本語タイトル');
 expect(parser.searchQueries(Array.from({length:20},(_,i)=>'Title '+i)).length).toBeLessThanOrEqual(6);
});

it('merges broader catalogue results instead of depending on a single source or exact spelling',async()=>{
 const {Store}=await import('../../app/core/db/store');const {AniListClient}=await import('../../app/core/metadata/anilist');
 const {readFileSync}=await import('node:fs');
 const base=JSON.parse(readFileSync('test/fixtures/anilist-home.json','utf8')).data.trending.media[0];
 const cowboy={...base,id:1,title:{english:'Cowboy Bebop',romaji:'Cowboy Bebop',native:'カウボーイビバップ',userPreferred:'Cowboy Bebop'},isAdult:false};
 const nearby={...base,id:2,title:{english:'Cowboy Adventure',romaji:'Cowboy Adventure',native:null,userPreferred:'Cowboy Adventure'},isAdult:false};
 const excluded={...base,id:3,isAdult:true};
 const queries:string[]=[];
 const store=new Store(':memory:');
 try{
  const client=new AniListClient(async(_url,init)=>{const q=JSON.parse(String(init?.body)).variables.search;queries.push(q);return new Response(JSON.stringify({data:{Page:{media:q==='cowboy'?[nearby,cowboy,excluded]:[]}}}));},store,{showAdult:()=>false,token:()=>null},parser);
  const results=await client.search('cowboy beebop');
  expect(queries).toEqual(['cowboy beebop','cowboy']);expect(results.map(r=>r.id)).toEqual([1,2]);
 }finally{store.close();}
});

describe('search filters', () => {
  const known = { genres: ['Action', 'Horror', 'Romance', 'Slice of Life'], tags: ['Isekai', 'Time Travel'] };
  const parse = (text: string) => Object.fromEntries(parseSearch(text, known));
  it('maps operators, tags and exclusions to Browse filters', () => {
    expect(parse('#isekai genre:romance -genre:horror year:2024 score:>80 eps:<13 format:movie status:airing sort:new blade'))
      .toEqual({ tags: 'Isekai', genres: 'Romance', exclude: 'Horror', year: '2024', score: '80', maxEp: '12', formats: 'MOVIE', status: 'RELEASING', sort: 'START_DATE_DESC', search: 'blade' });
    expect(parse('tag:"time travel" #slice-of-life #ACTION score:8.5 eps:12-26')).toEqual({ tags: 'Time Travel', genres: 'Slice of Life,Action', score: '85', minEp: '12', maxEp: '26' });
    expect(parse('eps:>24')).toEqual({ minEp: '25' });
  });
  it('keeps ordinary titles and unknown filters as the title', () => {
    for (const title of ['Re:Zero', 'Steins;Gate', 'Fate/stay night: Heaven', '86 -Eighty-Six-', '#unknown', 'year:soon', 'constructor:constructor', 'sort:constructor']) expect(parse(title)).toEqual({ search: title });
    expect(Object.fromEntries(parseSearch('#isekai', undefined))).toEqual({ search: '#isekai' });
  });
  it('finds loaded titles instantly, best match first and without repeats', () => {
    const cards = [[1, 'Other'], [2, 'Frieren'], [2, 'Frieren'], [3, 'Naruto']].map(([id, english]) => ({ id, title: { english, romaji: null, native: null } })) as MediaCard[];
    expect(localMatches('friern', cards).map(({ id }) => id)).toEqual([2]);
  });
});
