# Make it so the default deployment is "main"
DEPLOYMENT=${1:-main}
# Main deployment runs on default.yml alone, others on their own file on top
if [ "$DEPLOYMENT" = main ]; then NODE_ENV=; else NODE_ENV=$DEPLOYMENT; fi
# Start a screen called "discordbot-<deployment>" with the node process
/usr/bin/screen -LdmS discordbot-$DEPLOYMENT bash -c "NODE_ENV=$NODE_ENV node bin" ; exit
