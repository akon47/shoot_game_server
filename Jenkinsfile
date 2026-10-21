// shoot-game CI/CD (one job for both repositories), same shape as funcia / visit-counter:
//   push to shoot_game or shoot_game_server (master) → Jenkins (build.kimhwan.kr)
//   → protocol smoke test inside `docker build` → images → Docker Hub (akon47/shoot-game-web, akon47/shoot-game-server)
//   → ssh into the VM (10.10.10.221) → docker compose pull/up → smoke test against the deployed server.
// Both repos are checked out side by side because the server requires ../shoot_game/map_*.js.
pipeline {
    agent any

    options {
        disableConcurrentBuilds()
        timestamps()
        buildDiscarder(logRotator(numToKeepStr: '30'))
        skipDefaultCheckout()
    }

    triggers {
        githubPush()
    }

    parameters {
        booleanParam(name: 'SKIP_DEPLOY', defaultValue: false, description: '빌드·푸시만 하고 배포는 건너뜀')
    }

    environment {
        IMAGE_WEB             = 'akon47/shoot-game-web'
        IMAGE_SERVER          = 'akon47/shoot-game-server'
        TAG                   = "${env.BUILD_NUMBER}"
        GITHUB_CREDENTIALS_ID = 'git-hub'
        DOCKER_CREDENTIALS_ID = 'docker-hub'
        SSH_CREDENTIALS_ID    = 'shoot-game-deploy'
        DEPLOY_HOST           = 'deploy@10.10.10.221'
        DEPLOY_DIR            = '/srv/shoot-game'
        SSH_OPTS              = '-o StrictHostKeyChecking=no -o ConnectTimeout=15'
        WEB_URL               = 'http://10.10.10.221'
        SERVER_URL            = 'http://10.10.10.221:8080'
    }

    stages {
        stage('Clone') {
            steps {
                dir('shoot_game_server') {
                    git url: 'git@github.com:akon47/shoot_game_server.git', branch: 'master', credentialsId: GITHUB_CREDENTIALS_ID, changelog: true
                }
                dir('shoot_game') {
                    git url: 'git@github.com:akon47/shoot_game.git', branch: 'master', credentialsId: GITHUB_CREDENTIALS_ID, changelog: true
                }
            }
        }

        stage('Test server') {
            steps {
                // Starts the server inside the build and runs smoke-test.js against it (no bind mounts: snap Docker).
                sh 'docker build --pull -f shoot_game_server/Dockerfile --target test -t shoot-game-server-test:${TAG} .'
            }
            post {
                always {
                    sh 'docker rmi shoot-game-server-test:${TAG} >/dev/null 2>&1 || true'
                }
            }
        }

        stage('Build images') {
            steps {
                sh 'docker build -f shoot_game_server/Dockerfile --target runtime --build-arg APP_VERSION=${TAG} -t ${IMAGE_SERVER}:${TAG} -t ${IMAGE_SERVER}:latest .'
                sh 'docker build --pull --build-arg APP_VERSION=${TAG} -t ${IMAGE_WEB}:${TAG} -t ${IMAGE_WEB}:latest shoot_game'
            }
        }

        stage('Push') {
            steps {
                withCredentials([usernamePassword(credentialsId: DOCKER_CREDENTIALS_ID, usernameVariable: 'DH_USER', passwordVariable: 'DH_PASS')]) {
                    sh '''
                        echo "$DH_PASS" | docker login -u "$DH_USER" --password-stdin
                        docker push ${IMAGE_SERVER}:${TAG}
                        docker push ${IMAGE_SERVER}:latest
                        docker push ${IMAGE_WEB}:${TAG}
                        docker push ${IMAGE_WEB}:latest
                        docker logout
                    '''
                }
            }
        }

        stage('Deploy') {
            when { expression { !params.SKIP_DEPLOY } }
            steps {
                sshagent(credentials: [SSH_CREDENTIALS_ID]) {
                    sh '''
                        ssh ${SSH_OPTS} ${DEPLOY_HOST} "mkdir -p ${DEPLOY_DIR}"
                        tar -C shoot_game_server/deploy -cf - . | ssh ${SSH_OPTS} ${DEPLOY_HOST} "tar -C ${DEPLOY_DIR} -xmf -"
                        ssh ${SSH_OPTS} ${DEPLOY_HOST} "cd ${DEPLOY_DIR} && chmod +x deploy.sh && WEB_TAG=${TAG} SERVER_TAG=${TAG} ./deploy.sh"
                    '''
                }
            }
        }

        stage('Smoke test') {
            when { expression { !params.SKIP_DEPLOY } }
            steps {
                sh '''
                    curl -fsS --max-time 20 ${WEB_URL}/healthz
                    curl -fsS --max-time 20 ${WEB_URL}/ | grep -q "framework.js?v=${TAG}" || { echo "web: index.html does not carry build ${TAG}"; exit 1; }
                    code=$(curl -s -o /dev/null --max-time 20 -w "%{http_code}" ${SERVER_URL}/)
                    [ "$code" = "404" ] || { echo "server: unexpected HTTP ${code}"; exit 1; }
                    # Protocol smoke test against the deployed server, using the test script shipped in the image.
                    docker run --rm --network host ${IMAGE_SERVER}:${TAG} sh -c "sed 's#ws://localhost:8080#ws://10.10.10.221:8080#' smoke-test.js > /tmp/smoke.js && node /tmp/smoke.js"
                '''
            }
        }
    }

    post {
        always {
            sh 'docker image prune -f >/dev/null 2>&1 || true'
        }
    }
}
