import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = path => readFileSync('frontend/' + path,'utf8');
const css = read('enterprise-design-system.css').split('/* Executive V2.')[1];
const palette = Object.fromEntries([...css.matchAll(/--edu-([\w-]+):#([0-9a-f]{6});/gi)].map(m=>[m[1],m[2]]));

function luminance(hex) {
  return hex.match(/../g).reduce((sum,pair,i)=>{
    const v = parseInt(pair,16)/255;
    return sum + [0.2126,0.7152,0.0722][i] * (v<=0.04045 ? v/12.92 : ((v+0.055)/1.055)**2.4);
  },0);
}

test('Executive V2 text and chart tokens contrast with white',()=>{
  assert.ok(Object.keys(palette).length>=40);
  for(const [name,hex] of Object.entries(palette)){
    if(name.startsWith('bg-')) continue;
    const minimum = name.startsWith('chart-') || name==='control' ? 3 : 4.5;
    assert.ok(1.05/(luminance(hex)+0.05) >= minimum,name);
  }
});

test('Executive V2 keeps layout, type and visibility under the existing styles',()=>{
  assert.doesNotMatch(css,/(?:^|[;{])\s*(?:display|position|visibility|font[\w-]*|padding[\w-]*|margin[\w-]*|(?:min-|max-)?(?:width|height)|overflow[\w-]*|grid[\w-]*|flex[\w-]*|transform|line-height)\s*:/mi);
  assert.doesNotMatch(css,/opacity:\s*(?!1;)[0-9.]/);
  assert.match(css,/forced-colors:\s*active/);
  assert.match(css,/focus-visible/);
});

test('Results use supplied remarks and keep a contrasting guardian grade badge',()=>{
  for(const label of ['Excellent','Very good','Good','Satisfactory','Needs improvement','Below required standard','Pending assessment','Missing result']){
    assert.ok(css.includes('[data-edu-result="'+label+'" i]'),label);
  }
  assert.match(css,/\.gw-subject\[data-edu-result\] small b\s*\{[^}]*color:#fff/);
  assert.match(read('guardian-workspace.js'),/data-edu-result="[^"]*\.remark/);
});
