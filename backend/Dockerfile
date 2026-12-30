# The build runs once on the builder's own processor. The result is plain JavaScript,
# and bcrypt ships ready-made files for both Intel/AMD and Arm.
FROM --platform=$BUILDPLATFORM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:24-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
USER node
EXPOSE 3000
# Settings come from the server, never from the image.
# Update the tables first with: node dist/database/migrate.js
CMD ["node", "dist/main"]
