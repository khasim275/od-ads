module.exports = {
  apps: [{
    name: "od-ads",
    script: "server.js",
    instances: 1,
    exec_mode: "fork",
    autorestart: true,
    max_memory_restart: "300M",
    time: true,
    env: { NODE_ENV: "production" },
    error_file: "logs/od-ads-error.log",
    out_file: "logs/od-ads-out.log",
    merge_logs: true
  }]
};
