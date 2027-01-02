import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { allowed } from '../src/demo/guard'
import { demo } from '../src/demo/flag'

test('only the demo build is the demo', () => assert.equal(demo, false))
test('the demo reads its own files and sends nothing', () => {
  const page = 'https://demo.example/?studio'
  for (const file of ['/sounds/a.mp3', 'assets/b.js', 'https://demo.example/c', 'blob:https://demo.example/1', 'data:audio/wav;base64,AA'])
    assert.ok(allowed(file, 'GET', page), file)
  for (const file of ['/api/home', '/api', '/auth/x', '/logo.svg?song=1', 'https://other.example/a', 'http://demo.example/a', 'ws://demo.example/a', '//other.example/a'])
    assert.ok(!allowed(file, 'GET', page), file)
  for (const method of ['POST', 'put', 'DELETE']) assert.ok(!allowed('/sounds/a.mp3', method, page), method)
})
