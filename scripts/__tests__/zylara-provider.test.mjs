import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(import.meta.dirname, '..', '..');
const catalog = JSON.parse(fs.readFileSync(path.join(root, 'data', 'catalog.json'), 'utf8'));

test('bundled catalog ships the native ZylaraAI provider with API-driven models', () => {
  const provider = catalog.providers.find((entry) => entry.id === 'zylara-ai');
  assert.ok(provider, 'zylara-ai provider missing');
  assert.equal(provider.name, 'ZylaraAI');
  assert.equal(provider.baseUrl, 'https://api.zylara.dev');
  assert.equal(provider.consoleUrl, 'https://zylara.dev');
  assert.equal(provider.authEnv, 'ZYLARA_API_KEY');
  assert.deepEqual(provider.models, [], 'models and prices come from GET /v1/models');
  assert.equal(provider.defaultModelId, '');
  assert.equal(provider.endpoints['openai-chat'], '/v1/chat/completions');
  assert.equal(provider.endpoints['openai-responses'], '/v1/responses');
  assert.equal(provider.endpoints.anthropic, '/v1/messages');
  assert.equal(provider.endpoints.google, '/v1beta/models/{model}');
  assert.equal(provider.endpoints.models, '/v1/models');
});

test('the ZylaraAI provider never embeds prices in the renderer bundle', () => {
  const provider = catalog.providers.find((entry) => entry.id === 'zylara-ai');
  assert.ok(provider);
  const text = JSON.stringify(provider);
  assert.ok(!text.includes('"cost"'), 'the ZylaraAI seed must not carry pricing');
});
