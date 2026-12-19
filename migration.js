let migrationExportBusy = false;
let migrationExportMessage = '';

function migrationExportCard() {
 return roleOf(user) === 'a' ? `<div class="card"><h3>Migrar para o VendasColeta</h3>
 <p>Baixe um arquivo com os pacientes, programas, sessões, agenda, relatórios e gravações de toda a equipe.</p>
 <p class="mu">O arquivo contém dados sigilosos. Guarde-o em local seguro.</p>
 <button class="btn pr" type="button" data-a="migration-export" ${migrationExportBusy ? 'disabled' : ''}>Baixar arquivo de migração</button>
 <p role="status" class="mu">${esc(migrationExportMessage)}</p></div>` : '';
}

async function exportMigration() {
 if (roleOf(user) !== 'a' || migrationExportBusy) return;
 const activeUser = user;
 const read = async ref => (await ref.get({source:'server'})).docs.map(doc => ({...doc.data(), id:doc.id}));
 migrationExportBusy = true;
 migrationExportMessage = 'Buscando os dados salvos na nuvem…';
 render();
 try {
  if (navigator.onLine === false) throw new Error('Conecte-se à internet e tente novamente.');
  const [users, reports, recordings] = await Promise.all([
   read(fs.collection('users')), read(fs.collection('reports')), read(fs.collection('sessoes'))
  ]);
  const profiles = new Map(users.filter(u => ['a','f'].includes(u.r)).map(u => [u.k, u]));
  const owners = new Set([...profiles.keys(), activeUser.k, ...reports.map(r => r.k), ...recordings.map(r => r.k)]);
  for (let i = 0; i < localStorage.length; i++) {
   const key = localStorage.key(i);
   if (key?.startsWith(dk(''))) owners.add(key.slice(dk('').length));
  }
  const groups = [];
  for (const key of owners) {
   if (!key || key.includes('/')) throw new Error('Foi encontrado um usuário antigo sem identificação válida.');
   const profile = profiles.get(key);
   const group = {key, name:profile?.name || key, admin:profile?.r === 'a' || isAdminK(key)};
   const local = JSON.parse(localStorage.getItem(dk(key)) || 'null');
   for (const tab of TABS) {
    const records = await read(dref(key, tab));
    const byId = new Map(records.map(record => [record.id, record]));
    if (local?.[tab] != null && !Array.isArray(local[tab])) throw new Error('Os dados antigos deste aparelho estão incompletos.');
    for (const record of local?.[tab] || []) {
     if (!record?.id) throw new Error('Há um registro local sem identificação.');
     if (!byId.has(record.id)) byId.set(record.id, record);
    }
    group[tab] = [...byId.values()];
   }
   group.reports = [];
   for (const report of reports.filter(r => r.k === key)) {
    const snapshot = await fs.collection('reports').doc(report.id).collection('content').doc('body').get({source:'server'});
    const body = snapshot.data();
    if (typeof body?.html !== 'string') throw new Error('Há um relatório cujo conteúdo não foi encontrado.');
    group.reports.push({record:report, body});
   }
   group.recordings = [];
   for (const record of recordings.filter(r => r.k === key)) {
    if (['live','enviando'].includes(record.status) && Date.now() - Date.parse(record.last) < 120000) {
     throw new Error('Aguarde o fim das sessões em andamento e tente novamente.');
    }
    const segments = await read(fs.collection('sessoes').doc(record.id).collection('seg'));
    group.recordings.push({record:{...record, status:'done'}, segments});
   }
   if ([...TABS, 'reports', 'recordings'].some(tab => group[tab].length)) groups.push(group);
  }
  if (user !== activeUser) return;
  if (!groups.length) throw new Error('Nenhum registro clínico foi encontrado.');
  const backup = {format:'tia-tay-clinica', version:1, exportedAt:new Date().toISOString(), groups};
  const url = URL.createObjectURL(new Blob([JSON.stringify(backup)], {type:'application/json'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'tia-tay-migracao-' + dkey(new Date()) + '.json';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  migrationExportMessage = 'Arquivo gerado. Importe-o na aba Dados do VendasColeta.';
 } catch (error) {
  migrationExportMessage = error.code === 'permission-denied'
   ? 'O Firestore recusou a leitura. Confira as permissões da conta administradora.'
   : 'O arquivo não foi gerado. ' + (error.message || 'Tente novamente.');
 } finally {
  migrationExportBusy = false;
  if (user === activeUser) render();
 }
}
