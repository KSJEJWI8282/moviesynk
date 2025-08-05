// Глобальные переменные
let socket
const username = localStorage.getItem("username")
const roomId = localStorage.getItem("roomId")
let isHost = localStorage.getItem("isHost") === "true"
const videoPlayer = document.getElementById("videoPlayer")
const participants = new Map()
let isPlaying = false
let isSyncing = false
const io = window.io // Declare the io variable

// Инициализация
document.addEventListener("DOMContentLoaded", () => {
  if (!username || !roomId) {
    window.location.href = "index.html"
    return
  }

  initializeSocket()
  setupVideoPlayer()
  setupUI()
})

function initializeSocket() {
  socket = io()

  socket.on("connect", () => {
    updateConnectionStatus("Подключено", true)
    socket.emit("join-room", { roomId, username, isHost })
  })

  socket.on("disconnect", () => {
    updateConnectionStatus("Отключено", false)
  })

  socket.on("user-joined", (data) => {
    addParticipant(data.username, data.isHost)
    addSystemMessage(`${data.username} присоединился к комнате`)
    showNotification(`${data.username} присоединился`)
  })

  socket.on("user-left", (data) => {
    removeParticipant(data.username)
    addSystemMessage(`${data.username} покинул комнату`)
    showNotification(`${data.username} покинул комнату`)
  })

  socket.on("participants-list", (data) => {
    participants.clear()
    data.forEach((participant) => {
      addParticipant(participant.username, participant.isHost)
      // Обновляем статус хоста для текущего пользователя
      if (participant.username === username) {
        isHost = participant.isHost
        localStorage.setItem("isHost", isHost.toString())
        setupUI() // Обновляем интерфейс
      }
    })
  })

  socket.on("video-loaded", (data) => {
    if (data.username !== username) {
      loadVideoFromUrl(data.url, false)
      addSystemMessage(`${data.username} загрузил видео`)
    }
  })

  socket.on("video-play", (data) => {
    if (data.username !== username && !isSyncing) {
      syncVideoPlay(data.time)
      addSystemMessage(`${data.username} запустил воспроизведение`)
    }
  })

  socket.on("video-pause", (data) => {
    if (data.username !== username && !isSyncing) {
      syncVideoPause(data.time)
      addSystemMessage(`${data.username} поставил на паузу`)
    }
  })

  socket.on("video-seek", (data) => {
    if (data.username !== username && !isSyncing) {
      syncVideoSeek(data.time)
    }
  })

  socket.on("chat-message", (data) => {
    if (data.username !== username) {
      addMessage(data.username, data.message, data.timestamp)
    }
  })

  socket.on("room-error", (data) => {
    alert(data.message)
    window.location.href = "index.html"
  })
}

function setupVideoPlayer() {
  videoPlayer.addEventListener("loadedmetadata", updateTimeDisplay)
  videoPlayer.addEventListener("timeupdate", updateTimeDisplay)
  videoPlayer.addEventListener("ended", handleVideoEnd)

  videoPlayer.addEventListener("play", () => {
    if (!isSyncing && isHost) {
      isPlaying = true
      updatePlayButton()
      socket.emit("video-play", { roomId, time: videoPlayer.currentTime })
    }
  })

  videoPlayer.addEventListener("pause", () => {
    if (!isSyncing && isHost) {
      isPlaying = false
      updatePlayButton()
      socket.emit("video-pause", { roomId, time: videoPlayer.currentTime })
    }
  })

  videoPlayer.addEventListener("seeked", () => {
    if (!isSyncing && isHost) {
      socket.emit("video-seek", { roomId, time: videoPlayer.currentTime })
    }
  })
}

function setupUI() {
  document.getElementById("roomIdDisplay").textContent = roomId

  // Управление элементами интерфейса в зависимости от роли
  const loadVideoBtn = document.getElementById("loadVideoBtn")
  const videoUrl = document.getElementById("videoUrl")
  const playBtn = document.getElementById("playBtn")
  const pauseBtn = document.getElementById("pauseBtn")

  if (!isHost) {
    loadVideoBtn.style.display = "none"
    videoUrl.disabled = true
    videoUrl.placeholder = "Только создатель комнаты может загружать видео"
    playBtn.disabled = true
    pauseBtn.disabled = true
  } else {
    loadVideoBtn.style.display = "inline-flex"
    videoUrl.disabled = false
    videoUrl.placeholder = "Вставьте ссылку на видео (YouTube, Vimeo, прямая ссылка...)"
    playBtn.disabled = false
    pauseBtn.disabled = false
  }
}

function loadVideo() {
  const url = document.getElementById("videoUrl").value.trim()
  if (!url) {
    showNotification("Введите ссылку на видео")
    return
  }

  if (!isHost) {
    showNotification("Только создатель комнаты может загружать видео")
    return
  }

  loadVideoFromUrl(url, true)
}

function loadVideoFromUrl(url, broadcast = false) {
  // Обработка YouTube ссылок
  if (url.includes("youtube.com") || url.includes("youtu.be")) {
    const videoId = extractYouTubeId(url)
    if (videoId) {
      // Для YouTube используем embed
      const embedUrl = `https://www.youtube.com/embed/${videoId}?enablejsapi=1&autoplay=0&controls=1`
      createYouTubePlayer(embedUrl)
    }
  } else {
    // Для прямых ссылок на видео
    videoPlayer.src = url
    videoPlayer.style.display = "block"
    document.getElementById("videoPlaceholder").style.display = "none"
    document.getElementById("playBtn").disabled = !isHost
  }

  if (broadcast) {
    socket.emit("video-loaded", { roomId, url })
    addSystemMessage("Видео загружено")
  }
}

function extractYouTubeId(url) {
  const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/
  const match = url.match(regExp)
  return match && match[2].length === 11 ? match[2] : null
}

function createYouTubePlayer(embedUrl) {
  const iframe = document.createElement("iframe")
  iframe.src = embedUrl
  iframe.width = "100%"
  iframe.height = "100%"
  iframe.frameBorder = "0"
  iframe.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
  iframe.allowFullscreen = true

  const container = document.getElementById("videoPlayer").parentNode
  container.innerHTML = ""
  container.appendChild(iframe)
  document.getElementById("videoPlaceholder").style.display = "none"

  // Для YouTube отключаем стандартные кнопки управления
  document.getElementById("playBtn").style.display = "none"
  document.getElementById("pauseBtn").style.display = "none"
}

function togglePlay() {
  if (!videoPlayer.src || !isHost) return

  isSyncing = true
  if (videoPlayer.paused) {
    videoPlayer.play()
  } else {
    videoPlayer.pause()
  }
  setTimeout(() => {
    isSyncing = false
  }, 100)
}

function syncVideoPlay(time) {
  isSyncing = true
  if (videoPlayer.src) {
    videoPlayer.currentTime = time
    videoPlayer.play()
    isPlaying = true
    updatePlayButton()
  }
  setTimeout(() => {
    isSyncing = false
  }, 500)
}

function syncVideoPause(time) {
  isSyncing = true
  if (videoPlayer.src) {
    videoPlayer.currentTime = time
    videoPlayer.pause()
    isPlaying = false
    updatePlayButton()
  }
  setTimeout(() => {
    isSyncing = false
  }, 500)
}

function syncVideoSeek(time) {
  isSyncing = true
  if (videoPlayer.src) {
    videoPlayer.currentTime = time
  }
  setTimeout(() => {
    isSyncing = false
  }, 100)
}

function updatePlayButton() {
  const playBtn = document.getElementById("playBtn")
  const pauseBtn = document.getElementById("pauseBtn")

  if (isPlaying) {
    playBtn.style.display = "none"
    pauseBtn.style.display = "inline-flex"
  } else {
    playBtn.style.display = "inline-flex"
    pauseBtn.style.display = "none"
  }
}

function updateTimeDisplay() {
  const current = formatTime(videoPlayer.currentTime)
  const duration = formatTime(videoPlayer.duration)
  document.getElementById("timeDisplay").textContent = `${current} / ${duration}`
}

function formatTime(seconds) {
  if (isNaN(seconds)) return "00:00"
  const mins = Math.floor(seconds / 60)
  const secs = Math.floor(seconds % 60)
  return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`
}

function handleVideoEnd() {
  isPlaying = false
  updatePlayButton()
  addSystemMessage("Видео завершено")
}

function sendMessage() {
  const input = document.getElementById("messageInput")
  const message = input.value.trim()
  if (!message) return

  const timestamp = new Date().toISOString()
  addMessage(username, message, timestamp)
  socket.emit("chat-message", { roomId, message, timestamp })
  input.value = ""
}

function handleKeyPress(event) {
  if (event.key === "Enter") {
    sendMessage()
  }
}

function addMessage(author, text, timestamp) {
  const messagesContainer = document.getElementById("chatMessages")
  const messageDiv = document.createElement("div")
  messageDiv.className = "message"

  const time = new Date(timestamp).toLocaleTimeString()

  messageDiv.innerHTML = `
    <div class="message-author">${author}</div>
    <div class="message-text">${text}</div>
    <div class="message-time">${time}</div>
  `

  messagesContainer.appendChild(messageDiv)
  messagesContainer.scrollTop = messagesContainer.scrollHeight
}

function addSystemMessage(text) {
  const messagesContainer = document.getElementById("chatMessages")
  const messageDiv = document.createElement("div")
  messageDiv.className = "message system"
  messageDiv.innerHTML = `<i class="fas fa-info-circle"></i> ${text}`

  messagesContainer.appendChild(messageDiv)
  messagesContainer.scrollTop = messagesContainer.scrollHeight
}

function addParticipant(name, isHostUser) {
  participants.set(name, { isHost: isHostUser })
  updateParticipantsList()
}

function removeParticipant(name) {
  participants.delete(name)
  updateParticipantsList()
}

function updateParticipantsList() {
  const participantsList = document.getElementById("participantsList")
  participantsList.innerHTML = ""

  participants.forEach((data, name) => {
    const span = document.createElement("span")
    span.className = "participant"
    if (data.isHost) {
      span.className += " host"
      span.innerHTML = `<i class="fas fa-crown"></i> ${name}`
    } else {
      span.innerHTML = `<i class="fas fa-user"></i> ${name}`
    }
    participantsList.appendChild(span)
  })
}

function updateConnectionStatus(status, connected) {
  const statusElement = document.getElementById("connectionStatus")
  statusElement.textContent = status
  statusElement.style.color = connected ? "#4ecdc4" : "#ff6b6b"
}

function showNotification(message) {
  const notification = document.getElementById("notification")
  notification.textContent = message
  notification.classList.add("show")

  setTimeout(() => {
    notification.classList.remove("show")
  }, 3000)
}

function copyRoomId() {
  navigator.clipboard.writeText(roomId)
  showNotification("ID комнаты скопирован!")
}

function toggleFullscreen() {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen()
  } else {
    document.exitFullscreen()
  }
}

function leaveRoom() {
  if (confirm("Вы уверены, что хотите покинуть комнату?")) {
    socket.emit("leave-room", { roomId })
    localStorage.clear()
    window.location.href = "index.html"
  }
}

// Предотвращение случайного закрытия страницы
window.addEventListener("beforeunload", (e) => {
  e.preventDefault()
  e.returnValue = ""
})
