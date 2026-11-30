const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../logic.js');

const FOLDER = 'application/vnd.google-apps.folder';
function fakeDrive({ failAt = -1, failCode = 'tool_error', notFolder = false } = {}) {
  const calls = [];
  let n = 0;
  return {
    calls,
    callTool: async (server, tool, input) => {
      calls.push({ server, tool, input });
      const i = n++;
      if (i === failAt) throw { code: failCode, message: 'boom' };
      const id = 'F' + i;
      return { payload: { id, title: input.title, mimeType: notFolder ? 'application/vnd.google-apps.document' : FOLDER, viewUrl: 'https://drive.google.com/drive/folders/' + id } };
    },
  };
}

test('parseFolderId reads folder links and bare ids', () => {
  assert.equal(L.parseFolderId('https://drive.google.com/drive/folders/ABC_123-x?usp=sharing'), 'ABC_123-x');
  assert.equal(L.parseFolderId('https://drive.google.com/drive/u/0/folders/XYZ987654321'), 'XYZ987654321');
  assert.equal(L.parseFolderId(' 1AbCdEfGhIjKlMnOpQrStUvWxYz012345 '), '1AbCdEfGhIjKlMnOpQrStUvWxYz012345');
  assert.equal(L.parseFolderId(''), '');
  assert.equal(L.parseFolderId('hello world'), null);
  assert.equal(L.parseFolderId('https://example.com/x'), null);
});

test('createTestFolders makes the test folder then nine subfolders inside it', async () => {
  const d = fakeDrive();
  const r = await L.createTestFolders(d.callTool, { name: '2026-RNDT-A-시험', parentId: 'P1' });
  assert.equal(r.ok, true);
  assert.equal(r.url, 'https://drive.google.com/drive/folders/F0');
  assert.deepEqual(r.missing, []);
  assert.equal(d.calls.length, 10);
  assert.ok(d.calls.every(c => c.server === 'Google Drive' && c.tool === 'create_file' && c.input.contentMimeType === FOLDER));
  assert.deepEqual(d.calls[0].input, { title: '2026-RNDT-A-시험', contentMimeType: FOLDER, parentId: 'P1' });
  assert.deepEqual(d.calls.slice(1).map(c => c.input.title), L.FOLDERS);
  assert.ok(d.calls.slice(1).every(c => c.input.parentId === 'F0'));
});

test('createTestFolders refuses without a parent folder and never calls Drive', async () => {
  const d = fakeDrive();
  const r = await L.createTestFolders(d.callTool, { name: 'X', parentId: '' });
  assert.deepEqual([r.ok, r.code], [false, 'no_parent']);
  assert.equal(d.calls.length, 0);
});

test('createTestFolders reports a failure on the test folder with its code', async () => {
  const d = fakeDrive({ failAt: 0, failCode: 'server_not_connected' });
  const r = await L.createTestFolders(d.callTool, { name: 'X', parentId: 'P1' });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'server_not_connected');
  assert.equal(d.calls.length, 1);
});

test('createTestFolders keeps the link and lists missing subfolders when one fails', async () => {
  const d = fakeDrive({ failAt: 3 });
  const r = await L.createTestFolders(d.callTool, { name: 'X', parentId: 'P1' });
  assert.equal(r.ok, true);
  assert.equal(r.url, 'https://drive.google.com/drive/folders/F0');
  assert.deepEqual(r.missing, L.FOLDERS.slice(2));
  assert.equal(r.code, 'tool_error');
  assert.equal(d.calls.length, 4);
});

test('createTestFolders refuses a result that is not a folder', async () => {
  const r = await L.createTestFolders(fakeDrive({ notFolder: true }).callTool, { name: 'X', parentId: 'P1' });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'not_folder');
});
