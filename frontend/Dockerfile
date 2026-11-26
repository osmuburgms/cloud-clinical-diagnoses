FROM nginx:alpine

RUN rm -f /etc/nginx/conf.d/default.conf
COPY nginx.conf /etc/nginx/conf.d/default.conf

COPY login.html change-password.html app.html admin-users.html index.html /usr/share/nginx/html/
COPY styles.css auth.js login.js change-password.js app.js admin.js /usr/share/nginx/html/

EXPOSE 80
