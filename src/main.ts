import * as core from '@actions/core'
import * as github from '@actions/github'
import * as fs from 'fs'
import * as util from 'util'
import * as utils from './utils'
import {inspect} from 'util'

function truncateBody(body: string) {
  // 65536 characters is the maximum allowed for issues.
  const truncateWarning = '...*[Issue body truncated]*'
  if (body.length > 65536) {
    core.warning(`Issue body is too long. Truncating to 65536 characters.`)
    return body.substring(0, 65536 - truncateWarning.length) + truncateWarning
  }
  return body
}

function warnIfTypeNotApplied(issue: object, expectedType: string) {
  if (!expectedType) return
  // GitHub silently drops the type when the token lacks push access.
  const actualType = (issue as {type?: {name?: string} | null}).type?.name
  if (actualType?.toLowerCase() !== expectedType.toLowerCase()) {
    core.warning(
      `Issue type '${expectedType}' was not applied. The token needs push access to the repository to set the issue type.`
    )
  }
}

async function run(): Promise<void> {
  try {
    const inputs = {
      token: core.getInput('token'),
      repository: core.getInput('repository'),
      issueNumber: Number(core.getInput('issue-number')),
      title: core.getInput('title'),
      contentFilepath: core.getInput('content-filepath'),
      labels: utils.getInputAsArray('labels'),
      assignees: utils.getInputAsArray('assignees'),
      type: core.getInput('type')
    }
    core.debug(`Inputs: ${inspect(inputs)}`)

    const [owner, repo] = inputs.repository.split('/')
    core.debug(`Repo: ${inspect(repo)}`)

    const octokit = github.getOctokit(inputs.token)

    // Check the file exists
    if (await util.promisify(fs.exists)(inputs.contentFilepath)) {
      // Fetch the file content
      let fileContent = await fs.promises.readFile(inputs.contentFilepath, {
        encoding: 'utf8'
      })

      fileContent = truncateBody(fileContent)

      const issueNumber = await (async (): Promise<number> => {
        if (inputs.issueNumber) {
          // Update an existing issue
          const {data: issue} = await octokit.rest.issues.update({
            owner: owner,
            repo: repo,
            issue_number: inputs.issueNumber,
            title: inputs.title,
            body: fileContent,
            type: inputs.type || undefined
          })
          core.info(`Updated issue #${inputs.issueNumber}`)
          warnIfTypeNotApplied(issue, inputs.type)
          return inputs.issueNumber
        } else {
          // Create an issue
          const {data: issue} = await octokit.rest.issues.create({
            owner: owner,
            repo: repo,
            title: inputs.title,
            body: fileContent,
            type: inputs.type || undefined
          })
          core.info(`Created issue #${issue.number}`)
          warnIfTypeNotApplied(issue, inputs.type)
          return issue.number
        }
      })()

      // Apply labels
      if (inputs.labels.length > 0) {
        core.info(`Applying labels '${inputs.labels}'`)
        await octokit.rest.issues.addLabels({
          owner: owner,
          repo: repo,
          issue_number: issueNumber,
          labels: inputs.labels
        })
      }
      // Apply assignees
      if (inputs.assignees.length > 0) {
        core.info(`Applying assignees '${inputs.assignees}'`)
        await octokit.rest.issues.addAssignees({
          owner: owner,
          repo: repo,
          issue_number: issueNumber,
          assignees: inputs.assignees
        })
      }

      // Set output
      core.setOutput('issue-number', issueNumber)
    } else {
      core.info(`File not found at path '${inputs.contentFilepath}'`)
    }
  } catch (error) {
    core.debug(inspect(error))
    core.setFailed(utils.getErrorMessage(error))
  }
}

run()
