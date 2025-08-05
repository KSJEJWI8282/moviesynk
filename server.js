const express = require('express')
const http = require('http')
const socketIo = require('socket.io')
const path = require('path')

const app = express()
const server = http.createServer(app)
const io = socketIo(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
})

// Статические файлы
app.use(express.static(path.join(__dirname, 'public')))

// Хранилище комнат
const rooms = new Map()

// Socket.IO обработчики
io.on('connection', (socket) => {
  console.log('Пользователь подключился:', socket.id)

  socket.on('join-room', (data) => {
    const { roomId, username, isHost } = data
    
    // Создаем комнату если её нет
    if (!rooms.has(roomId)) {
      rooms.set(roomId, {
        participants: new Map(),
        currentVideo: null,
        isPlaying: false,
        currentTime: 0,
        host: null
      })
    }

    const room = rooms.get(roomId)
    
    // Определяем хоста
    let actualIsHost = false
    if (room.participants.size === 0 || isHost) {
      actualIsHost = true
      room.host = socket.id
    }

    // Добавляем участника
    room.participants.set(socket.id, {
      username,
      isHost: actualIsHost,
      socketId: socket.id
    })

    socket.join(roomId)
    socket.roomId = roomId
    socket.username = username

    // Отправляем список участников всем
    const participantsList = Array.from(room.participants.values())
    io.to(roomId).emit('participants-list', participantsList)

    // Уведомляем других о новом участнике
    socket.to(roomId).emit('user-joined', { username, isHost: actualIsHost })

    // Если есть текущее видео, отправляем его новому участнику
    if (room.currentVideo) {
      socket.emit('video-loaded', {
        username: 'Система',
        url: room.currentVideo
      })
      
      // Синхронизируем состояние воспроизведения
      if (room.isPlaying) {
        setTimeout(() => {
          socket.emit('video-play', {
            username: 'Система',
            time: room.currentTime
          })
        }, 1000)
      }
    }

    console.log(`${username} присоединился к комнате ${roomId} (хост: ${actualIsHost})`)
  })

  socket.on('video-loaded', (data) => {
    const { roomId, url } = data
    const room = rooms.get(roomId)

    if (room) {
      const participant = room.participants.get(socket.id)
      if (participant && participant.isHost) {
        room.currentVideo = url
        room.isPlaying = false
        room.currentTime = 0
        
        // Отправляем всем участникам
        io.to(roomId).emit('video-loaded', {
          username: participant.username,
          url
        })
        console.log(`Видео загружено в комнату ${roomId}: ${url}`)
      }
    }
  })

  socket.on('video-play', (data) => {
    const { roomId, time } = data
    const room = rooms.get(roomId)

    if (room) {
      const participant = room.participants.get(socket.id)
      if (participant && participant.isHost) {
        room.isPlaying = true
        room.currentTime = time
        
        // Отправляем всем кроме отправителя
        socket.to(roomId).emit('video-play', {
          username: participant.username,
          time
        })
        console.log(`Видео запущено в комнате ${roomId} на времени ${time}`)
      }
    }
  })

  socket.on('video-pause', (data) => {
    const { roomId, time } = data
    const room = rooms.get(roomId)

    if (room) {
      const participant = room.participants.get(socket.id)
      if (participant && participant.isHost) {
        room.isPlaying = false
        room.currentTime = time
        
        // Отправляем всем кроме отправителя
        socket.to(roomId).emit('video-pause', {
          username: participant.username,
          time
        })
        console.log(`Видео поставлено на паузу в комнате ${roomId} на времени ${time}`)
      }
    }
  })

  socket.on('video-seek', (data) => {
    const { roomId, time } = data
    const room = rooms.get(roomId)

    if (room) {
      const participant = room.participants.get(socket.id)
      if (participant && participant.isHost) {
        room.currentTime = time
        
        // Отправляем всем кроме отправителя
        socket.to(roomId).emit('video-seek', {
          username: participant.username,
          time
        })
      }
    }
  })

  socket.on('chat-message', (data) => {
    const { roomId, message, timestamp } = data
    const room = rooms.get(roomId)

    if (room) {
      const participant = room.participants.get(socket.id)
      if (participant) {
        // Отправляем всем кроме отправителя
        socket.to(roomId).emit('chat-message', {
          username: participant.username,
          message,
          timestamp
        })
        console.log(`Сообщение в комнате ${roomId} от ${participant.username}: ${message}`)
      }
    }
  })

  socket.on('leave-room', (data) => {
    handleUserLeave(socket)
  })

  socket.on('disconnect', () => {
    handleUserLeave(socket)
    console.log('Пользователь отключился:', socket.id)
  })

  function handleUserLeave(socket) {
    if (socket.roomId) {
      const room = rooms.get(socket.roomId)
      if (room && room.participants.has(socket.id)) {
        const participant = room.participants.get(socket.id)
        room.participants.delete(socket.id)

        // Уведомляем других участников
        socket.to(socket.roomId).emit('user-left', {
          username: participant.username
        })

        // Если комната пуста, удаляем её
        if (room.participants.size === 0) {
          rooms.delete(socket.roomId)
          console.log(`Комната ${socket.roomId} удалена`)
        } else {
          // Если ушел хост, назначаем нового
          if (participant.isHost) {
            const newHostEntry = room.participants.entries().next().value
            if (newHostEntry) {
              const [newHostId, newHostData] = newHostEntry
              newHostData.isHost = true
              room.host = newHostId
              
              // Обновляем список участников
              const participantsList = Array.from(room.participants.values())
              io.to(socket.roomId).emit('participants-list', participantsList)
              
              console.log(`Новый хост в комнате ${socket.roomId}: ${newHostData.username}`)
            }
          }
        }

        console.log(`${participant.username} покинул комнату ${socket.roomId}`)
      }
    }
  }
})

// Получение локального IP адреса
function getLocalIP() {
  const { networkInterfaces } = require('os')
  const nets = networkInterfaces()
  
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === 'IPv4' && !net.internal) {
        return net.address
      }
    }
  }
  return 'localhost'
}

// Маршруты
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'))
})

app.get('/room', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'room.html'))
})

// Запуск сервера
const PORT = process.env.PORT || 3000
const localIP = getLocalIP()

server.listen(PORT, '0.0.0.0', () => {
  console.log('🚀 MovieSync сервер запущен!')
  console.log(`📱 Локально: http://localhost:${PORT}`)
  console.log(`🌐 В сети: http://${localIP}:${PORT}`)
  console.log(`📋 Поделитесь ссылкой http://${localIP}:${PORT} с друзьями!`)
})

// Очистка пустых комнат каждые 5 минут
setInterval(() => {
  rooms.forEach((room, roomId) => {
    if (room.participants.size === 0) {
      rooms.delete(roomId)
      console.log(`Очищена пустая комната: ${roomId}`)
    }
  })
}, 5 * 60 * 1000)
