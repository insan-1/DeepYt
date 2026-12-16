'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadDomMarkers() {
  const sandbox = {
    console,
    Set,
    Map,
    WeakSet,
    Array,
    Object,
    String,
    Number,
    Boolean,
    RegExp,
    document: {
      querySelectorAll: () => [],
    },
  };
  sandbox.globalThis = sandbox;

  const root = path.resolve(__dirname, '..');
  for (const rel of ['src/shared/i18n.js', 'src/content/modules/dom-markers.js']) {
    const code = fs.readFileSync(path.join(root, rel), 'utf8');
    vm.runInNewContext(code, sandbox, { filename: rel });
  }
  return sandbox.DeepYt.modules.domMarkers;
}

test('Video altı aksiyon ve üç nokta (...) menü öğeleri TR+EN doğru sınıflandırılır', () => {
  const dm = loadDomMarkers();

  assert.equal(dm.classifyActionLabel('Teşekkürler'), 'thanks');
  assert.equal(dm.classifyActionLabel('Super Thanks'), 'thanks');
  assert.equal(dm.classifyActionLabel('Kaydet'), 'save');
  assert.equal(dm.classifyActionLabel('Save'), 'save');
  assert.equal(dm.classifyActionLabel('Bildir'), 'report');
  assert.equal(dm.classifyActionLabel('Report'), 'report');
  assert.equal(dm.classifyActionLabel('Klip'), 'clip');
  assert.equal(dm.classifyActionLabel('Clip'), 'clip');
  assert.equal(dm.classifyActionLabel('Sor'), 'ask');
  assert.equal(dm.classifyActionLabel('Ask'), 'ask');
  assert.equal(dm.classifyActionLabel('Sponsorluk hakkında bilgi'), '');
});
