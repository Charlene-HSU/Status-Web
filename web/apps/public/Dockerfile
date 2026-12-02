FROM nginxinc/nginx-unprivileged:stable-alpine
COPY apps/public/nginx.conf /etc/nginx/conf.d/default.conf
COPY apps/public/dist/ /usr/share/nginx/html/
EXPOSE 8080
