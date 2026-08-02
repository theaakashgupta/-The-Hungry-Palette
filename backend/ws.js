const { WebSocketServer } = require('ws');

let wss;

function init(server){
  wss = new WebSocketServer({ server, path: '/ws' });
  wss.on('connection', (socket) => {
    socket.send(JSON.stringify({ type: 'connected' }));
    socket.on('error', () => {}); // avoid unhandled error crashing the process on a dropped client
  });
  console.log('WebSocket server attached at /ws');
}

function broadcast(type, payload){
  if(!wss) return;
  const message = JSON.stringify({ type, payload });
  wss.clients.forEach((client) => {
    if(client.readyState === 1){ // OPEN
      client.send(message);
    }
  });
}

module.exports = { init, broadcast };
