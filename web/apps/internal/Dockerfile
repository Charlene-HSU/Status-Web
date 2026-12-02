FROM nginxinc/nginx-unprivileged:stable-alpine
COPY apps/internal/nginx.conf /etc/nginx/conf.d/default.conf
COPY apps/internal/dist/ /usr/share/nginx/html/
EXPOSE 8080
