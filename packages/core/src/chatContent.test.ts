import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  attachedText, decodeBase64Text, encodeBase64Text, fileText, inlineData, isTextFile, mediaTypeEssence, PDF_TYPE,
  textOf,
} from './chatContent.ts';

test('encodes and decodes text in every script', () => {
  for (const text of ['Bonjour é', 'שלום עולם', 'مرحبا بالعالم', '你好']) {
    assert.equal(decodeBase64Text(encodeBase64Text(text)), text);
  }
});

test('reads the text of a text file and none of a PDF', () => {
  const csv = { type: 'file' as const, name: 'a.csv', url: `data:text/csv;base64,${encodeBase64Text('a,b')}` };
  const pdf = { type: 'file' as const, name: 'a.pdf', url: 'data:application/pdf;base64,JVBERi0' };
  assert.equal(fileText(csv), 'a,b');
  assert.equal(fileText(pdf), null);
  assert.deepEqual(attachedText([{ type: 'text', text: 'hi' }, csv, pdf]), ['a,b']);
  assert.equal(textOf([{ type: 'text', text: 'hi' }, csv]), 'hi');
});

test('knows the text file types', () => {
  assert.equal(isTextFile('text/markdown'), true);
  assert.equal(isTextFile('text/plain; charset=utf-8'), true);
  assert.equal(isTextFile('application/json'), true);
  assert.equal(isTextFile('application/pdf'), false);
});

test('reads base64 data URLs with MIME parameters', () => {
  const encoded = encodeBase64Text('hello');
  assert.deepEqual(inlineData(`data:text/plain;charset=utf-8;base64,${encoded}`), {
    mediaType: 'text/plain', data: encoded,
  });
  assert.deepEqual(inlineData(`data:Text/Plain; charset="UTF8";base64,${encoded}`), {
    mediaType: 'text/plain', data: encoded,
  });
  assert.deepEqual(inlineData('data:application/pdf;name=book.pdf;base64,JVBE'), {
    mediaType: PDF_TYPE, data: 'JVBE',
  });
  assert.equal(fileText({ type: 'file', name: 'note.txt', url: `data:text/plain;charset=utf-8;base64,${encoded}` }),
    'hello');
});

test('a text file in a charset other than UTF-8 is no text file, where decoding it as UTF-8 garbles it', () => {
  // "Café" in ISO-8859-1: its é is one byte, which UTF-8 reads as a replacement character.
  const latin1 = btoa('Caf\xe9');
  const url = `data:text/plain;charset=iso-8859-1;base64,${latin1}`;
  assert.deepEqual(inlineData(url), { mediaType: 'text/plain;charset=iso-8859-1', data: latin1 });
  assert.equal(fileText({ type: 'file', name: 'menu.txt', url }), null);
  assert.equal(isTextFile('text/plain; charset=iso-8859-1'), false);
  assert.equal(isTextFile('text/csv; charset=windows-1252'), false);
  // A space before the `=` declares the same charset, as a media type parameter allows it there.
  assert.equal(isTextFile('text/plain; charset = iso-8859-1'), false);
  assert.equal(isTextFile('text/plain; charset =iso-8859-1'), false);
  assert.equal(fileText({
    type: 'file', name: 'menu.txt', url: `data:text/plain; charset = iso-8859-1;base64,${latin1}`,
  }), null);
  assert.equal(isTextFile('text/plain; charset = utf-8'), true);
});

test('reads a media type\'s essence in lower case, without its parameters or spaces', () => {
  assert.equal(mediaTypeEssence('Text/Plain; charset=UTF-8'), 'text/plain');
  assert.equal(mediaTypeEssence(' image/PNG '), 'image/png');
  assert.equal(mediaTypeEssence('application/pdf;x=1'), 'application/pdf');
  assert.equal(mediaTypeEssence(''), '');
});
